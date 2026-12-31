package com.youngjibbit95.nexus;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

// Internal to the native host. No plugin method accepts or returns a token.
// The caller owns consent, session checks and the pinned account transport.
final class CloudDevice {
    private static final String PROVIDER = "AndroidKeyStore";
    private final String alias, account, workspace;
    private final AtomicFile file;
    private final long sessionEnd;

    CloudDevice(Context context, String account, String workspace, long sessionEnd) {
        if (account == null || !account.matches("[A-Za-z0-9._:-]{1,128}") ||
            workspace == null || !UUID.fromString(workspace).toString().equals(workspace)) {
            throw new IllegalArgumentException("Invalid scope");
        }
        // The delimiter cannot occur in either component.
        String scope = sessionEnd==Long.MAX_VALUE ? "nexus.mobile.cloud.beta.login.v1"
            : "nexus.mobile.cloud.v1|" + account + "|" + workspace;
        try {
            byte[] digest = java.security.MessageDigest.getInstance("SHA-256")
                .digest(scope.getBytes(StandardCharsets.UTF_8));
            StringBuilder id = new StringBuilder("nx-cloud-");
            for (byte b : digest) id.append(String.format(java.util.Locale.ROOT,"%02x",b & 255));
            alias = id.toString();
        } catch (java.security.GeneralSecurityException e) {
            throw new IllegalStateException("Key service unavailable");
        }
        file = new AtomicFile(new File(context.getNoBackupFilesDir(), alias));
        this.account = account;
        this.workspace = workspace;
        this.sessionEnd = sessionEnd;
    }

    private KeyStore keyStore() throws Exception {
        KeyStore store = KeyStore.getInstance(PROVIDER);
        store.load(null);
        return store;
    }

    // Consume a successful pairDevice response exactly once, in the native layer.
    // Existing bindings require explicit revocation before pairing again.
    // Implemented by the trusted native account transport. It supplies its own
    // account bearer, HTTPS origin, redirect rejection and timeout.
    interface AccountApi {
        boolean isCurrent(String account, String workspace, long sessionEnd);
        String sessionBinding();
        JSONObject create(String path, JSONObject body) throws Exception;
        void revoke(String path) throws Exception;
    }

    String pair(AccountApi api, boolean consent) throws Exception {
        if (!consent || !api.isCurrent(account, workspace, sessionEnd)
                || System.currentTimeMillis() >= sessionEnd)
            throw new SecurityException("Inactive session");
        synchronized (CloudDevice.class) {
            if (keyStore().containsAlias(alias) || file.getBaseFile().exists())
                throw new SecurityException("Explicit unpair required");
        }
        String path = "/api/cloud/v1/workspaces/" + workspace + "/devices";
        JSONObject reply = api.create(path,new JSONObject()
            .put("client","mobile").put("name","Nexus Mobile"));
        if (!Boolean.TRUE.equals(reply.opt("ok"))) throw new SecurityException("Pairing failed");
        JSONObject issued = reply.getJSONObject("item");
        String id = issued.getString("id");
        if (!UUID.fromString(id).toString().equals(id)) throw new SecurityException("Invalid device");
        try {
            if (!api.isCurrent(account, workspace, sessionEnd) ||
                    !"Nexus Mobile".equals(issued.getString("name")))
                throw new SecurityException("Session or device changed");
            return accept(issued,api);
        } catch (Exception failure) {
            // Do not retry POST, or use another account to delete a device.
            if (api.isCurrent(account, workspace, sessionEnd)) api.revoke(path + "/" + id);
            throw failure;
        }
    }

    private String accept(JSONObject issued, AccountApi api) throws Exception {
        synchronized (CloudDevice.class) {
            String id = issued.getString("id");
            String token = issued.getString("token");
            java.text.SimpleDateFormat iso = new java.text.SimpleDateFormat(
                "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",java.util.Locale.ROOT);
            iso.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
            iso.setLenient(false);
            String expiry = issued.getString("expiresAt");
            java.util.Date parsed = iso.parse(expiry);
            if (parsed == null || !iso.format(parsed).equals(expiry)) throw new SecurityException("Expiry");
            long expiresAt = parsed.getTime();
            long now = System.currentTimeMillis();
            if (!"mobile".equals(issued.getString("client")) ||
                !UUID.fromString(id).toString().equals(id) ||
                !token.matches("nd_[A-Za-z0-9_-]{43}") ||
                expiresAt <= now || expiresAt > sessionEnd ||
                expiresAt - now > (api.sessionBinding()!=null ? 91L : 1L)*86400000L) throw new SecurityException("Invalid binding");
            storeRecord(new JSONObject().put("device",id).put("token",token)
                .put("expires",expiresAt).put("session",api.sessionBinding()));
            return id;
        }
    }

    static CloudDevice login(Context ctx) {
        return new CloudDevice(ctx,"beta","00000000-0000-0000-0000-000000000000",Long.MAX_VALUE);
    }

    void storeRecord(JSONObject data) throws Exception {
        synchronized (CloudDevice.class) {
            KeyStore store = keyStore();
            if (store.containsAlias(alias) || file.getBaseFile().exists())
                throw new SecurityException("Explicit unpair required");
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER);
            generator.init(new KeyGenParameterSpec.Builder(alias,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true).setKeySize(256).build());
            SecretKey key = generator.generateKey();
            byte[] plain = data.toString().getBytes(StandardCharsets.UTF_8);
            try {
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.ENCRYPT_MODE,key);
                c.updateAAD(alias.getBytes(StandardCharsets.UTF_8));
                byte[] nonce = c.getIV();
                if (nonce.length != 12) throw new SecurityException("Provider unavailable");
                byte[] sealed = c.doFinal(plain);
                FileOutputStream out = file.startWrite();
                try {
                    out.write(nonce);
                    out.write(sealed);
                    file.finishWrite(out);
                } catch (Exception failure) {
                    file.failWrite(out);
                    throw failure;
                }
            } catch (Exception failure) {
                store.deleteEntry(alias);
                file.delete();
                throw failure;
            } finally { Arrays.fill(plain,(byte)0); }
        }
    }

    interface JournalCall<T> { T send(String bearer) throws Exception; }

    // A pairing is tied to one verified API session, even after a WebView reload.
    private JSONObject binding(AccountApi api) throws Exception {
        synchronized (CloudDevice.class) {
            if (System.currentTimeMillis() >= sessionEnd) throw new SecurityException("Expired session");
            JSONObject data=readRecord();
            if (data==null) return null;
            if (!api.isCurrent(account,workspace,sessionEnd)) throw new SecurityException("Inactive session");
            if (!api.sessionBinding().equals(data.optString("session")) ||
                    System.currentTimeMillis() >= data.getLong("expires")) {
                forget();
                return null;
            }
            return data;
        }
    }

    JSONObject readRecord() throws Exception {
        synchronized (CloudDevice.class) {
            SecretKey key = (SecretKey) keyStore().getKey(alias,null);
            if (key == null && !file.getBaseFile().exists()) return null;
            if (key == null) throw new SecurityException("Pairing unavailable");
            byte[] sealed = file.readFully();
            if (sealed.length < 29 || sealed.length > 8192) throw new SecurityException("Invalid binding");
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,sealed,0,12));
            c.updateAAD(alias.getBytes(StandardCharsets.UTF_8));
            byte[] raw = c.doFinal(sealed,12,sealed.length-12);
            try {
                return new JSONObject(new String(raw, StandardCharsets.UTF_8));
            } finally { Arrays.fill(raw,(byte)0); }
        }
    }

    String currentDevice(AccountApi api) throws Exception {
        JSONObject data = binding(api);
        return data == null ? null : data.getString("device");
    }

    <T> T journal(AccountApi api, String device, JournalCall<T> trustedCall) throws Exception {
        JSONObject data = binding(api);
        if (data == null || !data.getString("device").equals(device) ||
                !api.isCurrent(account,workspace,sessionEnd)) throw new SecurityException("Inactive binding");
        return trustedCall.send(data.getString("token"));
    }

    void forget() throws Exception {
        synchronized (CloudDevice.class) {
            keyStore().deleteEntry(alias);
            file.delete();
        }
    }
}

// Native-only account session. The caller supplies the currently authenticated
// session object, never a URL, a WebView header or a device credential.
final class CloudConnection implements CloudDevice.AccountApi {
    interface Session {
        // Also checks account switch, local logout and session generation.
        boolean active(String account, String workspace, long end);
        String accountBearer();
        String binding();
        CloudWire.Connector connector();
    }
    private final String account, workspace, devices;
    private final long end;
    private final Session session;
    private final CloudDevice vault;
    private final java.util.concurrent.atomic.AtomicBoolean busy =
        new java.util.concurrent.atomic.AtomicBoolean();

    CloudConnection(Context context, String account, String workspace, long end, Session session) {
        this.vault = new CloudDevice(context,account,workspace,end);
        this.session = java.util.Objects.requireNonNull(session);
        this.account = account;
        this.workspace = workspace;
        this.end = end;
        this.devices = "/api/cloud/v1/workspaces/" + workspace + "/devices";
    }

    public boolean isCurrent(String a, String w, long expiry) {
        return account.equals(a) && workspace.equals(w) && end == expiry &&
            System.currentTimeMillis() < end && session.active(a,w,expiry);
    }
    private void check() {
        if (!isCurrent(account,workspace,end)) throw new SecurityException("Inactive session");
    }
    public String sessionBinding() { check(); return session.binding(); }
    String currentDevice() throws Exception {
        check();
        String device = vault.currentDevice(this);
        if (device == null) return null;
        org.json.JSONArray items = call("GET",devices,login(),null,65536).getJSONArray("item");
        for (int i=0;i<items.length();i++) {
            JSONObject row = items.getJSONObject(i);
            if (device.equals(row.opt("id")) && "mobile".equals(row.opt("client"))) return device;
        }
        check();
        vault.forget();
        return null;
    }
    private String login() {
        check();
        String bearer = session.accountBearer();
        if (bearer == null || bearer.matches("n[dg]_.*") ||
            !bearer.matches("[a-zA-Z0-9._~+/=:-]{1,2048}")) throw new SecurityException("Account required");
        return bearer;
    }
    private JSONObject call(String method, String path, String token, JSONObject data, int max) throws Exception {
        check();
        byte[] body = data == null ? null : data.toString().getBytes(StandardCharsets.UTF_8);
        byte[] bytes = CloudWire.request(method,path,token,body,max,this::check,session.connector());
        try {
            check();
            JSONObject reply = new JSONObject(StandardCharsets.UTF_8.newDecoder()
                .decode(java.nio.ByteBuffer.wrap(bytes)).toString());
            if (!Boolean.TRUE.equals(reply.opt("ok")) || reply.isNull("item"))
                throw new SecurityException("Cloud rejected request");
            return reply;
        } catch (org.json.JSONException | java.nio.charset.CharacterCodingException malformed) {
            throw new java.io.IOException("Invalid cloud reply");
        } finally { Arrays.fill(bytes,(byte)0); }
    }

    public JSONObject create(String path, JSONObject body) throws Exception {
        if (!devices.equals(path) || body.length()!=2 || !"mobile".equals(body.opt("client")) ||
            !"Nexus Mobile".equals(body.opt("name"))) throw new SecurityException("Invalid pair request");
        return call("POST",devices,login(),body,65536);
    }
    public void revoke(String path) throws Exception {
        if (!path.startsWith(devices + "/")) throw new SecurityException("Invalid scope");
        String id = path.substring(devices.length()+1);
        if (!UUID.fromString(id).toString().equals(id)) throw new SecurityException("Invalid device");
        JSONObject item = call("DELETE",path,login(),null,65536).getJSONObject("item");
        if (!id.equals(item.opt("id")) || !Boolean.TRUE.equals(item.opt("revoked")))
            throw new SecurityException("Revocation unconfirmed");
    }
    String pair(boolean consent) throws Exception {
        if (!busy.compareAndSet(false,true)) throw new IllegalStateException("Pairing in progress");
        try { return vault.pair(this,consent); } finally { busy.set(false); }
    }
    JSONObject pull(String device, String cursor, int limit) throws Exception {
        if (cursor == null || !cursor.matches("0|[a-f0-9-]{36}:[1-9][0-9]{0,4}:[1-9][0-9]{0,4}") ||
            limit<1 || limit>50) throw new IllegalArgumentException("Invalid cursor");
        String path = "/api/cloud/v1/changes?cursor=" + cursor + "&limit=" + limit;
        return vault.journal(this,device,token -> call("GET",path,token,null,4194304));
    }
    JSONObject push(String device, JSONObject mutation) throws Exception {
        if (mutation == null) throw new IllegalArgumentException("Missing change");
        return vault.journal(this,device,token ->
            call("POST","/api/cloud/v1/changes",token,mutation,65536));
    }
    void disconnect(String id) throws Exception {
        if (!busy.compareAndSet(false,true)) throw new IllegalStateException("Pairing in progress");
        try {
            vault.journal(this,id,token -> { revoke(devices + "/" + id); return true; });
            vault.forget();
        } finally { busy.set(false); }
    }
    void logout() throws Exception { vault.forget(); }
}

final class CloudWire {
    interface Connector {
        default boolean daily(){return false;}
        default String access(String token){return null;}
        default void keep(String key,String token,long expiry){}
        java.net.HttpURLConnection open(String path) throws java.io.IOException;
    }
    static final class Rejected extends java.io.IOException {
        final int status;
        int seconds, limit, added;
        String reason;
        // Never forward response text, account details or arbitrary server fields.
        static Rejected fromHttp(java.net.HttpURLConnection c, int status, boolean journal) {
            Rejected failure = new Rejected(status);
            if (status != 429 && !(journal && status == 400)) return failure;
            String mime = c.getContentType();
            if (mime == null || !mime.split(";",2)[0].trim().equalsIgnoreCase("application/json") ||
                c.getContentLengthLong() > 1024) return failure;
            try (java.io.InputStream stream = c.getErrorStream()) {
                if (stream == null) return failure;
                byte[] bytes = new byte[1025];
                int size = 0;
                while (size < bytes.length) {
                    int n = stream.read(bytes, size, bytes.length-size);
                    if (n < 0) break;
                    if (n == 0) return failure;
                    size += n;
                }
                if (size <= 1024) {
                    String text = java.nio.charset.StandardCharsets.UTF_8.newDecoder()
                        .decode(java.nio.ByteBuffer.wrap(bytes,0,size)).toString();
                    failure.hint(new org.json.JSONObject(text), journal);
                }
            } catch (java.io.IOException | org.json.JSONException ignored) { /* retain status only */ }
            return failure;
        }
        void hint(org.json.JSONObject body, boolean journal) {
            org.json.JSONObject error = body.optJSONObject("error");
            if (!Boolean.FALSE.equals(body.opt("ok")) || error == null) return;
            Object code = error.opt("code"), kind = error.opt("reason");
            if (status == 429 && "rate_limited".equals(code)) {
                Object n = error.opt("retryAfterSeconds");
                seconds = n instanceof Integer && (int)n >= 1 && (int)n <= 60 ? (int)n : 60;
            } else if (journal && status == 429 && "full".equals(code)) {
                int cap = "workspace_changes".equals(kind) ? 10000 : "workspace_bytes".equals(kind) ?
                    268435456 : "account_bytes".equals(kind) ? 1073741824 : 0;
                Object n = error.opt("added");
                if (cap > 0 && Integer.valueOf(cap).equals(error.opt("limit")) && n instanceof Integer &&
                    (int)n > 0 && (int)n <= (cap == 10000 ? 1 : 2097152)) {
                    reason = (String)kind;
                    limit = cap;
                    added = (int)n;
                }
            } else if (journal && status == 400 && "invalid".equals(code) &&
                       ("entry_too_large".equals(kind) || "update_required".equals(kind))) {
                reason = (String)kind;
            }
        }
        Rejected(int status) { super("Cloud request declined"); this.status=status; }
        String code() {
            switch(status) {
                case 400: return "invalid";
                case 401: return "unauthorized";
                case 403: return "forbidden";
                case 404: return "missing";
                case 409: return "conflict";
                case 410: return "expired";
                case 429: return seconds > 0 ? "rate_limited" : "full";
                default: return "unavailable";
            }
        }
    }
    static byte[] request(String method, String path, String token, byte[] body, int max,
                          Runnable current) throws java.io.IOException {
        return request(method,path,token,body,max,current,target -> {
            if (java.net.CookieHandler.getDefault()!=null)
                throw new SecurityException("Isolated HTTP session required");
            return (javax.net.ssl.HttpsURLConnection)
                new java.net.URL("https://nexus-api.cloud"+target).openConnection();
        });
    }
    static byte[] request(String method, String path, String token, byte[] body, int max,
                          Runnable current, Connector transport) throws java.io.IOException {
        if (transport.daily()) {
            String prefix="/api/cloud/v1/";
            if (path.equals("/auth/login")) {
                byte[] bytes=exchange(method,path,token,body,max,current,transport);
                try {
                    org.json.JSONObject user=new org.json.JSONObject(new String(bytes,java.nio.charset.StandardCharsets.UTF_8));
                    String original=user.getString("token");
                    if (!user.getBoolean("ok") || !original.matches("nxt_[A-Za-z0-9_-]{32}"))
                        throw new Rejected(401);
                    try {
                        byte[] result=exchange("POST",prefix+"enroll",original,new byte[]{123,125},65536,current,transport);
                        org.json.JSONObject bound=new org.json.JSONObject(new String(result,java.nio.charset.StandardCharsets.UTF_8));
                        if (!user.getJSONObject("user").getString("id").equals(bound.getJSONObject("user").getString("id")) ||
                            !user.getString("deviceId").equals(bound.getString("deviceId")) ||
                            !bound.getString("token").matches("nxr_[A-Za-z0-9_-]{43}")) throw new Rejected(401);
                        return result;
                    } finally {
                        try { exchange("POST","/auth/logout",original,new byte[]{123,125},65536,()->{},transport); }
                        catch(java.io.IOException ignored) {}
                    }
                } catch(org.json.JSONException e) { throw new Rejected(401); }
                finally { java.util.Arrays.fill(bytes,(byte)0); }
            }
            if(token==null || !token.matches("(nxr|nd)_[A-Za-z0-9_-]{43}"))throw new Rejected(401);
            String access=transport.access(token);
            if(access==null) {
                byte[] reply=exchange("POST",prefix+"renew",token,new byte[]{123,125},65536,current,transport);
                try {
                    org.json.JSONObject item=new org.json.JSONObject(new String(reply,java.nio.charset.StandardCharsets.UTF_8));
                    access=item.getString("token");
                    if(!item.getBoolean("ok") || !access.matches((token.startsWith("nd_")?"nd_":"nxa_")+"[A-Za-z0-9_-]{43}"))
                        throw new Rejected(401);
                    transport.keep(token,access,item.getLong("expiresAt"));
                } catch(org.json.JSONException e) {throw new Rejected(401);}
                finally {java.util.Arrays.fill(reply,(byte)0);}
            }
            if(path.equals("/auth/logout"))path=prefix+"end";
            token=access;
        }
        return exchange(method,path,token,body,max,current,transport);
    }
    private static byte[] exchange(String method, String path, String token, byte[] body, int max,
                          Runnable current, Connector transport) throws java.io.IOException {
        if (body != null && body.length>(path.equals("/api/cloud/v1/changes") && "POST".equals(method) ? 2101248 : 65536)) throw new IllegalArgumentException("Cloud body too large");
        boolean journal = path.equals("/api/cloud/v1/changes") && "POST".equals(method) ||
            "GET".equals(method) && path.matches("/api/cloud/v1/changes[?]cursor=(0|[a-f0-9-]{36}:[1-9][0-9]{0,4}:[1-9][0-9]{0,4})&limit=([1-9]|[1-4][0-9]|50)");
        String collection = "/api/cloud/v1/workspaces/[0-9a-f-]{36}/(?:devices|connections)";
        boolean admin = "GET".equals(method) && path.equals("/api/v1/session") ||
            "POST".equals(method) && path.equals("/auth/logout") ||
            ("GET".equals(method) || "POST".equals(method)) &&
                (path.equals("/api/cloud/v1/workspaces") || path.matches(collection)) ||
            "DELETE".equals(method) && path.matches(collection + "/[0-9a-f-]{36}");
        boolean login = method.equals("POST") && path.equals("/auth/login") && token==null;
        boolean renewal=transport.daily() && "POST".equals(method) && path.equals("/api/cloud/v1/renew") &&
                token!=null && token.matches("(nxr|nd)_[A-Za-z0-9_-]{43}");
        admin=admin || (transport.daily() && "POST".equals(method) &&
            (path.equals("/api/cloud/v1/enroll") || path.equals("/api/cloud/v1/end")));
        if ((!renewal && !journal && !admin && !login) || ("POST".equals(method) != (body != null)) ||
            (!renewal && !login && (token==null || (journal ? !token.matches("nd_[a-zA-Z0-9_-]{43}") :
             (token.matches("n[dg]_.*") || !token.matches("[a-zA-Z0-9._~+/=:-]{1,2048}"))))))
            throw new SecurityException("Cloud scope mismatch");
        current.run();
        java.net.HttpURLConnection c=transport.open(path);
        try {
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(9000);
            c.setReadTimeout(9000);
            c.setRequestMethod(method);
            c.setRequestProperty("Accept","application/json");
            c.setRequestProperty("Accept-Encoding","identity");
            if (journal) {
                c.setRequestProperty("X-Nexus-Journal","notes-v2");
                c.setRequestProperty("X-Nexus-Canvas","boards-v1");
            }
            c.setRequestProperty("Cache-Control","no-store");
            if (!login) c.setRequestProperty("Authorization","Bearer "+token);
            if (body != null) {
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(body.length);
                c.setRequestProperty("Content-Type","application/json");
                current.run();
                try (java.io.OutputStream out=c.getOutputStream()) { out.write(body); }
            }
            int status=c.getResponseCode();
            current.run();
            if (status!=200) throw Rejected.fromHttp(c,status,journal);
            String type=c.getContentType();
            if (type==null || !type.split(";",2)[0].trim().equalsIgnoreCase("application/json") ||
                c.getContentLengthLong()>max) throw new java.io.IOException("Invalid cloud payload");
            try (java.io.InputStream in=c.getInputStream();
                 java.io.ByteArrayOutputStream data=new java.io.ByteArrayOutputStream()) {
                byte[] block=new byte[8192];
                for(int n;(n=in.read(block))!=-1;) {
                    if (data.size()+n>max) throw new java.io.IOException("Cloud reply too large");
                    data.write(block,0,n);
                }
                current.run();
                return data.toByteArray();
            }
        } finally { c.disconnect(); }
    }
}
