package com.youngjibbit95.nexus;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.text.InputType;
import android.view.WindowManager;
import android.widget.EditText;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;
import org.json.JSONArray;
import org.json.JSONObject;

// This bridge has no production switch. The separate debug package only speaks
// to the synthetic, TLS-authenticated loopback fixture. No arbitrary fetch API.
@CapacitorPlugin(name="NexusCloud")
public final class NexusCloudPlugin extends Plugin {
    private static final String WORKSPACES = "/api/cloud/v1/workspaces";
    private final ExecutorService queue = Executors.newSingleThreadExecutor();
    private final AtomicLong generation = new AtomicLong();
    private volatile Login login;
    private volatile Handle handle;
    private volatile boolean destroyed;

    @Override public Boolean shouldOverrideLoad(android.net.Uri url) {
        if (!enabled()) return null;
        return localPage(url) ? null : Boolean.TRUE;
    }

    private static boolean localPage(android.net.Uri url) {
        return url!=null && "https".equals(url.getScheme()) && "localhost".equals(url.getHost()) &&
            url.getPort()==-1 && url.getUserInfo()==null;
    }

    private boolean localView() {
        String page=getBridge().getWebView().getUrl();
        return page!=null && localPage(android.net.Uri.parse(page));
    }

    private boolean enabled() {
        return !destroyed && Build.VERSION.SDK_INT >= 34 &&
            (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0 &&
            "com.youngjibbit95.nexus.cloudtest".equals(getContext().getPackageName());
    }

    // Capacitor installs a process-global CookieHandler. Android HttpEngine
    // ignores that handler and the global Authenticator, with no shared cache.
    @android.annotation.TargetApi(34)
    private static final class Lab implements CloudWire.Connector {
        final android.net.http.HttpEngine engine;
        Lab(Context context) {
            engine = new android.net.http.HttpEngine.Builder(context.getApplicationContext())
                .setEnableQuic(false)
                .setEnableHttpCache(android.net.http.HttpEngine.Builder.HTTP_CACHE_DISABLED,0)
                .build();
        }
        void shutdown() { engine.shutdown(); }
        public java.net.HttpURLConnection open(String path) throws IOException {
            return (java.net.HttpURLConnection) engine.openConnection(
                new java.net.URL("https://127.0.0.1:8443"+path));
        }
    }

    private static void require(boolean valid) {
        if (!valid) throw new SecurityException("Inactive session");
    }
    private static boolean uuid(String value) {
        try { return value!=null && UUID.fromString(value).toString().equals(value); }
        catch (IllegalArgumentException ex) { return false; }
    }

    private final class Login {
        final String account, bearer, binding;
        final Lab lab;
        final long epoch;
        final LinkedHashMap<String,CloudConnection> opened = new LinkedHashMap<>();
        long expires;

        Login(String account, String token, long epoch) throws Exception {
            require(account!=null && account.matches("[A-Za-z0-9._:-]{1,128}") &&
                token.matches("[a-zA-Z0-9._~+/=:-]{1,2048}") && !token.matches("n[dg]_.*"));
            this.account=account;
            this.bearer=token;
            this.epoch=epoch;
            this.binding=android.util.Base64.encodeToString(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.UTF_8)),android.util.Base64.NO_WRAP);
            this.lab=new Lab(getContext());
        }

        boolean current() {
            return enabled() && epoch==generation.get() && login==this &&
                System.currentTimeMillis() < expires;
        }

        JSONObject request(String verb, String path, JSONObject body, Runnable guard) throws Exception {
            byte[] raw=CloudWire.request(verb,path,bearer,body==null ? null :
                body.toString().getBytes(StandardCharsets.UTF_8),65536,guard,lab);
            try {
                guard.run();
                JSONObject result=new JSONObject(StandardCharsets.UTF_8.newDecoder()
                    .decode(java.nio.ByteBuffer.wrap(raw)).toString());
                require(Boolean.TRUE.equals(result.opt("ok")));
                return result;
            } finally { Arrays.fill(raw,(byte)0); }
        }

        void verify() throws Exception {
            JSONObject s=request("GET","/api/v1/session",null,
                () -> require(enabled() && generation.get()==epoch)).getJSONObject("session");
            require(account.equals(s.opt("userId")) && ("admin".equals(s.opt("role")) ||
                "owner".equals(s.opt("role"))) && Boolean.TRUE.equals(s.opt("emailVerified")) &&
                (Boolean.FALSE.equals(s.opt("deviceVerificationRequired")) ||
                 (Boolean.TRUE.equals(s.opt("deviceVerificationRequired")) &&
                  Boolean.TRUE.equals(s.opt("deviceVerified")))));
            Object until=s.opt("expiresAt");
            require(until instanceof Number && ((Number)until).doubleValue()==((Number)until).longValue());
            expires=((Number)until).longValue();
            require(expires>System.currentTimeMillis() && expires<=9007199254740991L);
        }

        JSONArray workspaces() throws Exception {
            JSONArray rows=request("GET",WORKSPACES,null,()->require(current())).getJSONArray("item");
            JSONArray result=new JSONArray();
            for (int i=0;i<rows.length();i++) result.put(workspace(rows.getJSONObject(i)));
            return result;
        }

        void end(boolean remote) throws Exception {
            boolean cleared=true;
            try {
                for (CloudConnection c: opened.values()) {
                    try { c.logout(); } catch (Exception ex) { cleared=false; }
                }
                if (remote) {
                    try { request("POST","/auth/logout",new JSONObject(),()->{}); }
                    catch (CloudWire.Rejected r) { if (r.status!=401) throw r; }
                }
                if (!cleared) throw new IOException("Unable to clear vault");
            } finally { lab.shutdown(); }
        }
    }

    private final class Handle implements CloudConnection.Session {
        final String workspace, id=UUID.randomUUID().toString();
        final Login owner;
        final CloudConnection connection;
        volatile boolean closed;
        Handle(Login l, String workspace) {
            this.owner=l;
            this.workspace=workspace;
            this.connection=new CloudConnection(getContext(),l.account,workspace,l.expires,this);
        }
        public boolean active(String a,String w,long end) {
            return !closed && handle==this && owner.current() && owner.expires==end &&
                owner.account.equals(a) && workspace.equals(w);
        }
        public String accountBearer() { return owner.bearer; }
        public String binding() { return owner.binding; }
        public CloudWire.Connector connector() { return owner.lab; }
        void check() { require(active(owner.account,workspace,owner.expires)); }
    }

    private static JSObject workspace(JSONObject row) throws Exception {
        String id=row.getString("id"), name=row.getString("name");
        require(uuid(id) && name.length()<=80 && !name.trim().isEmpty());
        return new JSObject().put("id",id).put("name",name);
    }
    private static JSObject failure(int status, String code) {
        return new JSObject().put("status",status).put("body",new JSObject().put("ok",false)
            .put("error",new JSObject().put("code",code)));
    }
    private interface Job { JSObject run() throws Exception; }
    private void run(PluginCall call, Job job) {
        if (!enabled()) { call.reject("Cloud disabled","disabled"); return; }
        ((Activity)getContext()).runOnUiThread(()->{
            if (!enabled() || !localView()) { call.reject("Cloud disabled","disabled"); return; }
            queue.execute(()->runChecked(call,job));
        });
    }
    private void runChecked(PluginCall call, Job job) {
        try {
            require(enabled());
            call.resolve(job.run());
        } catch (CloudWire.Rejected ex) {
            call.reject("Cloud request declined",ex.code());
        } catch (SecurityException ex) {
            call.reject("Cloud authorization required","unauthorized");
        } catch (Exception ex) {
            call.reject("Cloud unavailable","unavailable");
        }
    }

    @PluginMethod public void authenticate(PluginCall call) {
        if (!enabled()) { call.reject("Cloud disabled","disabled"); return; }
        String account=call.getString("account");
        if (login!=null) {
            run(call,()->{ Login l=owner(call); return new JSObject()
                .put("account",l.account).put("expiresAt",l.expires); });
            return;
        }
        long epoch=generation.incrementAndGet();
        Activity activity=(Activity)getContext();
        activity.runOnUiThread(()->{
            if (!enabled() || !localView() || activity.isFinishing() || epoch!=generation.get()) {
                call.reject("Authentication cancelled","cancelled"); return;
            }
            EditText field=new EditText(activity);
            field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            field.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO);
            field.setSaveEnabled(false);
            AlertDialog dialog=new AlertDialog.Builder(activity)
                .setTitle("Nexus Cloud · Lokaler Test")
                .setMessage("Nur den kurzlebigen synthetischen Testzugang für 127.0.0.1 eingeben.")
                .setView(field)
                .setOnCancelListener(d->call.reject("Authentication cancelled","cancelled"))
                .setNegativeButton("Abbrechen",(d,i)->call.reject("Authentication cancelled","cancelled"))
                .setPositiveButton("Prüfen",(d,i)->{
                    String token=field.getText().toString();
                    field.getText().clear();
                    run(call,()->{
                        require(epoch==generation.get() && login==null);
                        Login candidate=new Login(account,token,epoch);
                        try {
                            candidate.verify();
                            require(epoch==generation.get() && login==null);
                            login=candidate;
                            return new JSObject().put("account",account).put("expiresAt",candidate.expires);
                        } catch(Exception ex) { candidate.lab.shutdown();throw ex; }
                    });
                }).create();
            dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            dialog.show();
        });
    }

    private Login owner(PluginCall call) {
        Login l=login;
        require(l!=null && l.current() && l.account.equals(call.getString("account")));
        return l;
    }
    private Handle use(PluginCall call) {
        Handle h=handle;
        require(h!=null && h.id.equals(call.getString("session")));
        h.check(); return h;
    }

    @PluginMethod public void workspaces(PluginCall c) {
        run(c,()->new JSObject().put("items",owner(c).workspaces()));
    }

    @PluginMethod public void createWorkspace(PluginCall c) {
        run(c,()->{
            Login l=owner(c);
            String name=c.getString("name");
            require(name!=null && !name.trim().isEmpty() && name.length()<=80);
            String id=UUID.randomUUID().toString();
            JSObject result=workspace(l.request("POST",WORKSPACES,
                new JSONObject().put("id",id).put("name",name.trim()),()->require(l.current())).getJSONObject("item"));
            require(id.equals(result.getString("id")) && name.trim().equals(result.getString("name")));
            return result;
        });
    }

    @PluginMethod public void open(PluginCall c) {
        run(c,()->{
            Login l=owner(c);
            String id=c.getString("workspace");
            require(uuid(id));
            JSONArray rows=l.workspaces();
            boolean found=false;
            for (int i=0;i<rows.length();i++) if (id.equals(rows.getJSONObject(i).opt("id"))) found=true;
            require(found && l.current());
            Handle h=new Handle(l,id);
            handle=h;
            l.opened.put(id,h.connection);
            try {
                String device=h.connection.currentDevice();
                h.check();
                return new JSObject().put("session",h.id).put("device",device==null ? JSONObject.NULL : device);
            } catch(Exception e) { h.closed=true;throw e; }
        });
    }

    @PluginMethod public void pair(PluginCall c) {
        run(c,()->{
            Handle h=use(c);
            String device=h.connection.pair(Boolean.TRUE.equals(c.getData().opt("consent")));
            h.check();
            return new JSObject().put("device",device);
        });
    }

    private void journal(PluginCall c,boolean write) {
        run(c,()->{
            Handle h=use(c);
            String device=c.getString("device");
            require(uuid(device));
            try {
                JSONObject result=write ? h.connection.push(device,c.getObject("mutation")) :
                    h.connection.pull(device,c.getString("cursor"),c.getInt("limit",0));
                h.check();
                return new JSObject().put("status",200).put("body",
                    new JSObject().put("ok",true).put("item",result.get("item")));
            } catch (CloudWire.Rejected e) {
                h.check();
                return failure("unavailable".equals(e.code()) ? 503 : e.status,e.code());
            } catch (SecurityException e) { return failure(401,"unauthorized"); }
        });
    }
    @PluginMethod public void push(PluginCall c) { journal(c,true); }
    @PluginMethod public void pull(PluginCall c) { journal(c,false); }
    @PluginMethod public void disconnect(PluginCall c) {
        run(c,()->{ Handle h=use(c); h.connection.disconnect(c.getString("device")); return new JSObject(); });
    }
    @PluginMethod public void close(PluginCall c) {
        Handle h=handle;
        if (h!=null && h.id.equals(c.getString("session"))) h.closed=true;
        c.resolve();
    }
    @PluginMethod public void signOut(PluginCall c) { finish(c,c.getString("account")); }
    private void finish(PluginCall c,String account) {
        Login l=login;
        if (l!=null && !l.account.equals(account)) { c.reject("Account mismatch","invalid");return; }
        generation.incrementAndGet();
        login=null; handle=null;
        if (l==null) { c.resolve();return; }
        queue.execute(()->{
            try { l.end(true); c.resolve(); }
            catch(Exception e) { c.reject("Remote logout unconfirmed","unavailable"); }
        });
    }
    @Override protected void handleOnDestroy() {
        destroyed=true;
        generation.incrementAndGet();
        Login l=login;
        login=null;handle=null;
        if (l!=null) queue.execute(()->l.lab.shutdown());
        queue.shutdown();
    }
}
