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
// to one fixed HTTPS destination per package. No arbitrary fetch API.
@CapacitorPlugin(name="NexusCloud")
public final class NexusCloudPlugin extends Plugin {
    private static final String WORKSPACES = "/api/cloud/v1/workspaces";
    private final ExecutorService queue = Executors.newSingleThreadExecutor();
    private final AtomicLong generation = new AtomicLong();
    private volatile Login login;
    private boolean prompting;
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

    private static boolean daily(Context c) {
        return "com.youngjibbit95.nexus.clouddaily".equals(c.getPackageName()) &&
            (c.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE)==0;
    }
    private boolean enabled() {
        if (daily(getContext())) return !destroyed && Build.VERSION.SDK_INT >= 34;
        return !destroyed && Build.VERSION.SDK_INT >= 34 &&
            (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0 &&
            ("com.youngjibbit95.nexus.cloudtest".equals(getContext().getPackageName()) ||
             "com.youngjibbit95.nexus.cloudbeta".equals(getContext().getPackageName()));
    }

    // Capacitor installs a process-global CookieHandler. Android HttpEngine
    // ignores that handler and the global Authenticator, with no shared cache.
    @android.annotation.TargetApi(34)
    private static final class Lab implements CloudWire.Connector {
        final android.net.http.HttpEngine engine;
        final String deviceId;
        final boolean daily;
        Lab(Context context,String deviceId) {
            daily=NexusCloudPlugin.daily(context);
            this.deviceId=deviceId;
            engine = new android.net.http.HttpEngine.Builder(context.getApplicationContext())
                .setEnableQuic(false)
                .setEnableHttpCache(android.net.http.HttpEngine.Builder.HTTP_CACHE_DISABLED,0)
                .build();
        }
        private final java.util.HashMap<String,String> access=new java.util.HashMap<>();
        private final java.util.HashMap<String,Long> deadlines=new java.util.HashMap<>();
        public boolean daily(){ return daily; }
        public synchronized String access(String key) {
            Long end=deadlines.get(key);
            return end!=null && end>System.currentTimeMillis()+30000 ? access.get(key) : null;
        }
        public synchronized void keep(String key,String value,long expires) {
            if(access.size()>=24){ access.clear();deadlines.clear(); }
            access.put(key,value);
            deadlines.put(key,Math.min(System.currentTimeMillis()+300000,expires));
        }
        synchronized void shutdown() { access.clear();deadlines.clear();engine.shutdown(); }
        public java.net.HttpURLConnection open(String path) throws IOException {
            java.net.HttpURLConnection request=(java.net.HttpURLConnection) engine.openConnection(
                new java.net.URL(daily ? "https://nexus-api.cloud"+
                    (path.equals("/api/v1/session")?"/api/cloud/v1/account":path) : "https://127.0.0.1:8443"+path));
            if (deviceId!=null && (path.equals("/auth/login") || path.equals("/api/v1/session"))) {
                request.setRequestProperty("X-Nexus-Device-Id",deviceId);
                request.setRequestProperty("X-Nexus-Device-Label","Nexus Mobile");
            }
            return request;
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
        String role,username;
        JSONObject mobileViews;
        final java.util.LinkedHashSet<String> scopes=new java.util.LinkedHashSet<>();

        Login(String account, String token, long epoch) throws Exception {
            require(account!=null && account.matches("[A-Za-z0-9._:-]{1,128}") &&
                token.matches("[a-zA-Z0-9._~+/=:-]{1,2048}") && !token.matches("n[dg]_.*"));
            this.account=account;
            this.bearer=token;
            this.epoch=epoch;
            this.binding=android.util.Base64.encodeToString(MessageDigest.getInstance("SHA-256")
                .digest(token.getBytes(StandardCharsets.UTF_8)),android.util.Base64.NO_WRAP);
            this.lab=new Lab(getContext(),beta()?deviceId():null);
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
            mobileViews = null;
            JSONObject rights = s.optJSONObject("mobileViews");
            if (rights != null) {
                mobileViews = new JSONObject();
                for (String id : Arrays.asList("canvas","flux")) {
                    if (rights.opt(id) instanceof Boolean) mobileViews.put(id,rights.opt(id));
                }
            }
            role=s.optString("cloudRole","");
            username=s.optString("username","");
            if (!Boolean.TRUE.equals(s.opt("cloudEligible")) ||
                !Arrays.asList("developer","admin","owner").contains(role)) throw new CloudWire.Rejected(403);
            require(account.equals(s.opt("userId")) && !username.isEmpty() &&
                (!beta() || lab.deviceId.equals(s.opt("deviceId"))) && Boolean.TRUE.equals(s.opt("emailVerified")) &&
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

        void persist() throws Exception {
            if (!beta()) return;
            CloudDevice vault=CloudDevice.login(getContext());
            vault.forget();
            vault.storeRecord(new JSONObject().put("account",account).put("token",bearer)
                .put("scopes",new JSONArray(scopes)));
        }

        void end(boolean remote) throws Exception {
            boolean cleared=true;
            try {
                if (beta()) {
                    try { CloudDevice.login(getContext()).forget(); } catch(Exception e) { cleared=false; }
                    for (String id:scopes) {
                        try { new CloudDevice(getContext(),account,id,expires).forget(); }
                        catch(Exception e) { cleared=false; }
                    }
                }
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
            if (ex.status==401 || ex.status==403) invalidate();
            if (ex.seconds > 0) call.reject(ex.code(),ex.code(),new JSObject().put("retryAfterSeconds",ex.seconds));
            else call.reject(ex.code(),ex.code());
        } catch (SecurityException ex) {
            call.reject("unauthorized","unauthorized");
        } catch (IOException ex) {
            call.reject("offline","offline");
        } catch (Exception ex) {
            call.reject("Cloud unavailable","unavailable");
        }
    }

    private void invalidate() {
        Login l=login;
        if(l==null)return;
        generation.incrementAndGet();
        login=null;handle=null;
        try { l.end(false); } catch (Exception ignored) { /* authorization is closed */ }
    }

    @PluginMethod public void authenticate(PluginCall call) {
        if (beta()) { refresh(call); return; }
        if (!getContext().getPackageName().endsWith(".cloudtest")) {
            call.reject("disabled","disabled"); return;
        }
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
            if (l.scopes.add(id)) l.persist();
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
                JSObject error = new JSObject().put("code",e.code());
                if (e.seconds > 0) error.put("retryAfterSeconds",e.seconds);
                if (e.reason != null) error.put("reason",e.reason);
                if (e.limit > 0) error.put("limit",e.limit).put("added",e.added);
                return new JSObject().put("status","unavailable".equals(e.code()) ? 503 : e.status)
                    .put("body",new JSObject().put("ok",false).put("error",error));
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
        if (l==null) {
            queue.execute(()->{
                try {
                    if (beta()) {
                        CloudDevice record=CloudDevice.login(getContext());
                        JSONObject stored=record.readRecord();
                        if (stored!=null) {
                            require(account!=null && account.equals(stored.opt("account")));
                            Login stale=new Login(account,stored.getString("token"),generation.get());
                            JSONArray ids=stored.getJSONArray("scopes");
                            for(int i=0;i<ids.length();i++)stale.scopes.add(ids.getString(i));
                            stale.end(true);
                        }
                    }
                    c.resolve();
                } catch (Exception e) { c.reject("Remote logout unconfirmed","unavailable"); }
            });
            return;
        }
        queue.execute(()->{
            try { l.end(true); c.resolve(); }
            catch(Exception e) { c.reject("Remote logout unconfirmed","unavailable"); }
        });
    }
    private boolean beta() {
        return enabled() && (daily(getContext()) || getContext().getPackageName().endsWith(".cloudbeta")) &&
            !getBridge().getConfig().isLoggingEnabled() &&
            (getBridge().getConfig().getAllowNavigation()==null ||
             getBridge().getConfig().getAllowNavigation().length==0);
    }

    private String deviceId() throws Exception {
        android.util.AtomicFile file=new android.util.AtomicFile(new java.io.File(
            getContext().getNoBackupFilesDir(),"native-beta-id"));
        if (!file.getBaseFile().exists()) {
            String id=UUID.randomUUID().toString();
            java.io.FileOutputStream out=file.startWrite();
            try { out.write(id.getBytes(StandardCharsets.US_ASCII));file.finishWrite(out); }
            catch(Exception e) { file.failWrite(out);throw e; }
            return id;
        }
        String id=new String(file.readFully(),StandardCharsets.US_ASCII);
        require(uuid(id));
        return id;
    }

    @PluginMethod public void profile(PluginCall c) {
        c.resolve(new JSObject().put("beta",beta()).put("daily",daily(getContext())));
    }

    private JSObject identity(Login candidate) throws Exception {
        require(candidate.current());
        return new JSObject().put("mobileViews",candidate.mobileViews).put("account",candidate.account).put("role",candidate.role)
            .put("username",candidate.username).put("expiresAt",candidate.expires);
    }

    @PluginMethod public void login(PluginCall call) {
        if (!beta()) { call.reject("disabled","disabled"); return; }
        Activity activity=(Activity)getContext();
        activity.runOnUiThread(()->{
            if (!beta() || !localView() || activity.isFinishing() || login!=null || prompting) {
                call.reject("Login unavailable","invalid");return;
            }
            prompting=true;
            long epoch=generation.incrementAndGet();
            android.widget.LinearLayout fields=new android.widget.LinearLayout(activity);
            fields.setOrientation(android.widget.LinearLayout.VERTICAL);
            EditText user=new EditText(activity), password=new EditText(activity);
            user.setHint("E-Mail oder Benutzername");
            password.setHint("Passwort");
            password.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_PASSWORD);
            for (EditText field:new EditText[]{user,password}) {
                field.setImportantForAutofill(android.view.View.IMPORTANT_FOR_AUTOFILL_NO);
                field.setSaveEnabled(false);
                fields.addView(field);
            }
            AlertDialog dialog=new AlertDialog.Builder(activity)
                .setTitle("Mit Nexus anmelden")
                .setMessage(daily(getContext()) ? "Privates Konto · nexus-api.cloud" : "Interne Beta · 127.0.0.1 · Nur Testkonten")
                .setView(fields)
                .setOnDismissListener(d->prompting=false)
                .setOnCancelListener(d->call.reject("cancelled","cancelled"))
                .setNegativeButton("Abbrechen",(d,i)->call.reject("cancelled","cancelled"))
                .setPositiveButton("Anmelden",(d,i)->{
                    String identifier=user.getText().toString().trim();
                    String secret=password.getText().toString();
                    password.getText().clear();user.getText().clear();
                    run(call,()->begin(epoch,identifier,secret));
                }).create();
            dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            dialog.show();
        });
    }

    private JSObject begin(long epoch,String identifier,String password) throws Exception {
        require(beta() && epoch==generation.get() && login==null && !identifier.isEmpty() &&
            identifier.length()<=320 && !password.isEmpty() && password.length()<=1024);
        CloudDevice vault=CloudDevice.login(getContext());
        require(vault.readRecord()==null);
        Lab lab=new Lab(getContext(),deviceId());
        byte[] body=new JSONObject().put("identifier",identifier).put("password",password)
            .put("rememberSession",false).toString().getBytes(StandardCharsets.UTF_8);
        byte[] data=null;
        JSONObject result;
        try {
            data=CloudWire.request("POST","/auth/login",null,body,65536,
                ()->require(beta() && generation.get()==epoch),lab);
            result=new JSONObject(new String(data,StandardCharsets.UTF_8));
            require(Boolean.TRUE.equals(result.opt("ok")) && deviceId().equals(result.opt("deviceId")));
        } finally {
            lab.shutdown();
            Arrays.fill(body,(byte)0);
            if (data!=null) Arrays.fill(data,(byte)0);
        }
        Login candidate=new Login(result.getJSONObject("user").getString("id"),result.getString("token"),epoch);
        try {
            candidate.verify();
            require(epoch==generation.get() && login==null);
            candidate.persist();
            login=candidate;
            return identity(candidate);
        } catch(Exception failure) {
            login=null;
            candidate.end(true);
            throw failure;
        }
    }

    @PluginMethod public void current(PluginCall c) {
        if(!beta()) { c.resolve(null);return; }
        run(c,()->{
            Login l=login;
            if (l==null) {
                long epoch=generation.get();
                JSONObject cached=CloudDevice.login(getContext()).readRecord();
                if (cached==null) return null;
                l=new Login(cached.getString("account"),cached.getString("token"),epoch);
                JSONArray history=cached.getJSONArray("scopes");
                for(int i=0;i<history.length();i++)l.scopes.add(history.getString(i));
                if (generation.get()!=epoch) { l.lab.shutdown();throw new SecurityException(); }
                login=l;
            }
            l.verify();
            return identity(l);
        });
    }

    @PluginMethod public void refresh(PluginCall c) {
        run(c,()->{
            require(beta());
            Login l=owner(c);
            l.verify();
            return identity(l);
        });
    }

    private static JSONArray scopes(JSONArray list) throws Exception {
        java.util.HashSet<String> seen=new java.util.HashSet<>();
        require(list!=null && list.length()>0 && list.length()<=5);
        for(int i=0;i<list.length();i++) {
            require(list.get(i) instanceof String);
            String key=list.getString(i);
            require(seen.add(key) && Arrays.asList("drafts:write","notes:read","notes:write","notes:create","planning:propose").contains(key));
        }
        require(!seen.contains("notes:write") || seen.contains("notes:read"));
        return list;
    }

    private static JSObject info(JSONObject item,boolean connection,boolean created) throws Exception {
        JSObject row=workspace(item);
        java.time.Instant.parse(item.getString("expiresAt"));
        row.put("expiresAt",item.getString("expiresAt"));
        if (connection) {
            row.put("scopes",scopes(item.getJSONArray("scopes")));
            if (created) {
                require(item.getString("code").matches("[a-f0-9]{32}"));
                row.put("code",item.getString("code"));
            } else {
                require(Arrays.asList("pending","connected").contains(item.opt("status")));
                row.put("status",item.getString("status"));
                JSONArray rows=item.optJSONArray("reviews"), reviews=new JSONArray();
                for(int i=0;rows!=null && i<rows.length();i++) {
                    JSONObject review=rows.getJSONObject(i);
                    String requestId=review.getString("id"), summary=review.getString("summary");
                    require(uuid(requestId) && summary.length()<=740);
                    reviews.put(new JSONObject().put("id",requestId).put("summary",summary));
                }
                row.put("reviews",reviews);
            }
        } else {
            require("main".equals(item.opt("client")) || "mobile".equals(item.opt("client")));
            row.put("client",item.getString("client"));
        }
        return row;
    }

    private void manage(PluginCall c,boolean connection,String method) {
        run(c,()->{
            require(beta());
            Login l=owner(c);
            String workspace=c.getString("workspace"), id=c.getString("id");
            require(uuid(workspace));
            String path=WORKSPACES+"/"+workspace+(connection ? "/connections" : "/devices");
            if (connection && "GET".equals(method) && c.getData().has("decision")) {
                String decision=c.getString("decision"), requestId=c.getString("requestId"), link=c.getString("connectionId");
                require(uuid(requestId) && uuid(link) && ("accept".equals(decision) || "dismiss".equals(decision)));
                JSONObject body=new JSONObject().put("decision",decision).put("requestId",requestId).put("connectionId",link);
                require(Boolean.TRUE.equals(l.request("POST",path,body,()->require(l.current())).getJSONObject("item").opt("decided")));
                return new JSObject().put("items",new JSONArray());
            }
            if ("POST".equals(method)) {
                JSONArray list=scopes(c.getData().getJSONArray("scopes")), ids=c.getData().getJSONArray("noteIds");
                boolean read=false;
                for(int i=0;i<list.length();i++) if ("notes:read".equals(list.get(i))) read=true;
                require(connection && ids.length()<=32 && (ids.length()>0)==read);
                java.util.HashSet<String> known=new java.util.HashSet<>();
                for(int i=0;i<ids.length();i++) {
                    require(ids.get(i) instanceof String);
                    String note=ids.getString(i);
                    require(!note.trim().isEmpty() && note.length()<=128 && known.add(note));
                }
                JSONObject body=new JSONObject().put("scopes",list).put("noteIds",ids);
                JSONObject item=l.request(method,path,body,()->require(l.current())).getJSONObject("item");
                return info(item,true,true);
            }
            if ("DELETE".equals(method)) {
                require(uuid(id));
                JSONObject item=l.request(method,path+"/"+id,null,()->require(l.current())).getJSONObject("item");
                require(id.equals(item.opt("id")) && Boolean.TRUE.equals(item.opt("revoked")));
                if (!connection) {
                    CloudDevice d=new CloudDevice(getContext(),l.account,workspace,l.expires);
                    JSONObject bound=d.readRecord();
                    if (bound!=null && id.equals(bound.opt("device"))) {
                        d.forget();
                        if (handle!=null && handle.workspace.equals(workspace)) handle.closed=true;
                    }
                }
                return new JSObject();
            }
            JSONArray items=l.request("GET",path,null,()->require(l.current())).getJSONArray("item");
            JSONArray result=new JSONArray();
            for(int i=0;i<items.length();i++)result.put(info(items.getJSONObject(i),connection,false));
            return new JSObject().put("items",result);
        });
    }

    @PluginMethod public void devices(PluginCall c) { manage(c,false,"GET"); }
    @PluginMethod public void connections(PluginCall c) { manage(c,true,"GET"); }
    @PluginMethod public void createConnection(PluginCall c) { manage(c,true,"POST"); }
    @PluginMethod public void revokeDevice(PluginCall c) { manage(c,false,"DELETE"); }
    @PluginMethod public void revokeConnection(PluginCall c) { manage(c,true,"DELETE"); }

    @Override protected void handleOnDestroy() {
        destroyed=true;
        generation.incrementAndGet();
        Login l=login;
        login=null;handle=null;
        if (l!=null) queue.execute(()->l.lab.shutdown());
        queue.shutdown();
    }
}
