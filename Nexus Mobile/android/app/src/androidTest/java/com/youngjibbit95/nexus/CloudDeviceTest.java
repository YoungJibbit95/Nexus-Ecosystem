package com.youngjibbit95.nexus;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

// Never touches the installed user's app, an existing key alias or a real service.
@RunWith(AndroidJUnit4.class)
public final class CloudDeviceTest {
    private static Context fixture() {
        Context c=InstrumentationRegistry.getInstrumentation().getTargetContext();
        assumeTrue("com.youngjibbit95.nexus.cloudtest".equals(c.getPackageName()));
        return c;
    }

    private static final class API implements CloudDevice.AccountApi {
        final String account="lab-"+UUID.randomUUID();
        final String workspace=UUID.randomUUID().toString();
        final String device=UUID.randomUUID().toString();
        final long expires=System.currentTimeMillis()+180000;
        String binding=UUID.randomUUID().toString();
        boolean current=true;
        boolean invalid;
        int issued, revoked;

        CloudDevice vault(Context ctx) { return new CloudDevice(ctx,account,workspace,expires); }
        public boolean isCurrent(String account, String workspace, long end) {
            return current && this.account.equals(account) && this.workspace.equals(workspace) && expires==end;
        }
        public String sessionBinding() { return binding; }
        public JSONObject create(String path, JSONObject request) throws Exception {
            assertEquals("/api/cloud/v1/workspaces/"+workspace+"/devices",path);
            assertEquals("mobile",request.getString("client"));
            assertEquals("Nexus Mobile",request.getString("name"));
            issued++;
            SimpleDateFormat iso=new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT);
            iso.setTimeZone(TimeZone.getTimeZone("UTC"));
            return new JSONObject().put("ok",true).put("item",new JSONObject()
                .put("id",device).put("name","Nexus Mobile").put("client","mobile")
                .put("token","nd_"+android.util.Base64.encodeToString(new byte[32],
                    android.util.Base64.NO_WRAP|android.util.Base64.NO_PADDING|android.util.Base64.URL_SAFE))
                .put("expiresAt",iso.format(new Date(expires+(invalid ? 10000 : -10000)))));
        }
        public void revoke(String path) {
            assertEquals("/api/cloud/v1/workspaces/"+workspace+"/devices/"+device,path);
            revoked++;
        }
    }

    @Test public void resumeAfterRestartAndForgetOnSessionRotation() throws Exception {
        Context ctx=fixture();
        API api=new API();
        CloudDevice d=api.vault(ctx);
        try {
            assertNull(d.currentDevice(api));
            assertEquals(api.device,d.pair(api,true));
            CloudDevice restored=api.vault(ctx);
            assertEquals(api.device,restored.currentDevice(api));
            assertTrue(restored.journal(api,api.device,t->t.startsWith("nd_") && t.length()==46));
            assertThrows(SecurityException.class,()->restored.pair(api,true));
            assertThrows(SecurityException.class,()->restored.journal(api,UUID.randomUUID().toString(),t->true));
            assertEquals(1,api.issued);
            api.current=false;
            assertThrows(SecurityException.class,()->restored.journal(api,api.device,t->true));
            api.current=true;
            api.binding=UUID.randomUUID().toString();
            assertNull(restored.currentDevice(api));
            assertNull(d.currentDevice(api));
        } finally { d.forget(); }
    }

    @Test public void requireConsentAndRevokeInvalidPairing() throws Exception {
        Context ctx=fixture();
        API api=new API();
        CloudDevice d=api.vault(ctx);
        try {
            assertThrows(SecurityException.class,()->d.pair(api,false));
            assertEquals(0,api.issued);
            api.invalid=true;
            assertThrows(SecurityException.class,()->d.pair(api,true));
            assertEquals(1,api.revoked);
            assertNull(d.currentDevice(api));
        } finally { d.forget(); }
    }

    @Test public void onlyDocumentedCloudLimitsCrossTheBridge() throws Exception {
        JSONObject error = new JSONObject().put("code","rate_limited").put("retryAfterSeconds",8);
        JSONObject body = new JSONObject().put("ok",false).put("error",error);
        CloudWire.Rejected account = new CloudWire.Rejected(429);
        account.hint(body,false);
        assertEquals("rate_limited",account.code());
        assertEquals(8,account.seconds);
        error.put("code","full").put("reason","workspace_bytes").put("limit",268435456).put("added",195061);
        CloudWire.Rejected quota = new CloudWire.Rejected(429);
        quota.hint(body,false);
        assertNull(quota.reason);
        quota.hint(body,true);
        assertEquals("full",quota.code());
        assertEquals("workspace_bytes",quota.reason);
        assertEquals(195061,quota.added);
        CloudWire.Rejected bad = new CloudWire.Rejected(429);
        error.put("limit","268435456");
        bad.hint(body,true);
        assertNull(bad.reason);
        assertEquals(0,bad.limit);
    }
}
