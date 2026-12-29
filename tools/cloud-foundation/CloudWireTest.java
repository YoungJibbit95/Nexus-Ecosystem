package com.youngjibbit95.nexus;

import javax.net.ssl.HttpsURLConnection;
import java.io.*;
import java.net.*;
import java.security.cert.Certificate;
import java.util.concurrent.atomic.AtomicInteger;

// Standalone JVM test. This VM never opens a real socket.
public final class CloudWireTest {
    static int status=200;
    static String response="{}", contentType="application/json; charset=utf-8";
    static boolean closed;
    static Stub last;
    static class Stub extends HttpsURLConnection {
        final ByteArrayOutputStream body = new ByteArrayOutputStream();
        Stub(URL url) { super(url); closed=false; }
        public void disconnect(){closed=true;}
        public boolean usingProxy(){return false;}
        public void connect(){}
        public String getCipherSuite(){return "test";}
        public Certificate[] getLocalCertificates(){return null;}
        public Certificate[] getServerCertificates(){return null;}
        public int getResponseCode(){return status;}
        public String getContentType(){return contentType;}
        public long getContentLengthLong(){return -1;}
        public InputStream getInputStream(){return new ByteArrayInputStream(response.getBytes());}
        public OutputStream getOutputStream(){return body;}
    }
    interface Attempt {void run() throws Exception;}
    static int count;
    static void denied(Attempt attempt) throws Exception {
        try {attempt.run();throw new AssertionError("request accepted");}
        catch(IOException|SecurityException|IllegalArgumentException expected){count++;}
    }
    static void check(boolean b){if(!b)throw new AssertionError();count++;}
    public static void main(String[] args) throws Exception {
        URL.setURLStreamHandlerFactory(p -> new URLStreamHandler(){
            protected URLConnection openConnection(URL u) {
                if(!"https".equals(u.getProtocol()) || !u.getHost().equals("nexus-api.cloud") ||
                        u.getPort()!=-1)throw new AssertionError("origin");
                return last = new Stub(u);
            }
        });
        String base="/api/cloud/v1/", journal=base+"changes", read=journal+"?cursor=0&limit=25";
        String id="b479494a-0f38-47c6-989a-85e58edb34d4";
        String devices=base+"workspaces/"+id+"/devices",account="synthetic",token="nd_"+"a".repeat(43);
        byte[] body="{}".getBytes();
        Runnable ok=()->{};
        CloudWire.request("POST",devices,account,body,64,ok);
        check(closed && !last.getInstanceFollowRedirects() && !last.getUseCaches() &&
            last.getConnectTimeout()==9000 && last.getReadTimeout()==9000 &&
            last.body.toString().equals("{}") && last.getRequestProperty("Authorization").equals("Bearer "+account));
        CloudWire.request("DELETE",devices+"/"+id,account,null,64,ok);
        check(last.body.size()==0 && last.getRequestMethod().equals("DELETE"));
        CloudWire.request("GET",read,token,null,64,ok);
        check(closed && last.getRequestProperty("Authorization").equals("Bearer "+token));
        CloudWire.request("POST",journal,token,body,64,ok);
        check(last.getRequestMethod().equals("POST") && last.getURL().getPath().equals(journal));
        denied(()->CloudWire.request("GET",read,account,null,64,ok));
        denied(()->CloudWire.request("POST",devices,token,body,64,ok));
        denied(()->CloudWire.request("POST",devices,"ng_example",body,64,ok));
        denied(()->CloudWire.request("POST",devices,"x\r\ny",body,64,ok));
        denied(()->CloudWire.request("GET",read+"&limit=51",token,null,64,ok));
        denied(()->CloudWire.request("GET","//example.invalid",token,null,64,ok));
        denied(()->CloudWire.request("POST",journal,token,new byte[65537],64,ok));
        for(int code:new int[]{301,302,307,308,401,403,409,503}){
            status=code;
            denied(()->CloudWire.request("GET",read,token,null,64,ok));
            check(closed);
        }
        status=200;
        contentType="text/html";
        denied(()->CloudWire.request("GET",read,token,null,64,ok));
        contentType="application/json";
        response="x".repeat(65);
        denied(()->CloudWire.request("GET",read,token,null,64,ok));
        response="{}";
        AtomicInteger n=new AtomicInteger();
        denied(()->CloudWire.request("GET",read,token,null,64,()->{
            if(n.incrementAndGet()==3)throw new SecurityException("changed session");
        }));
        check(closed);
        CookieHandler.setDefault(new CookieManager());
        denied(()->CloudWire.request("GET",read,token,null,64,ok));

        // The isolated native connector must continue to work under Capacitor's
        // process-wide cookie manager, without sharing it with the WebView.
        CloudWire.Connector lab=path->last=new Stub(new URL("https://127.0.0.1:8443"+path));
        String list=base+"workspaces", inspect="/api/v1/session", logout="/auth/logout";
        for (String endpoint:new String[]{list,devices,inspect}) {
            CloudWire.request("GET",endpoint,account,null,64,ok,lab);
            check(closed && last.getRequestProperty("Cookie")==null &&
                last.getRequestProperty("Authorization").equals("Bearer "+account));
            denied(()->CloudWire.request("GET",endpoint,token,null,64,ok,lab));
            denied(()->CloudWire.request("GET",endpoint,"ng_"+"g".repeat(43),null,64,ok,lab));
        }
        for (String endpoint:new String[]{list,logout}) {
            CloudWire.request("POST",endpoint,account,body,64,ok,lab);
            check(closed && last.getRequestMethod().equals("POST") && last.body.toString().equals("{}"));
            denied(()->CloudWire.request("POST",endpoint,token,body,64,ok,lab));
        }
        denied(()->CloudWire.request("POST",inspect,account,body,64,ok,lab));
        denied(()->CloudWire.request("GET",logout,account,null,64,ok,lab));
        denied(()->CloudWire.request("DELETE",list,account,null,64,ok,lab));
        denied(()->CloudWire.request("GET",list+"?scope=other",account,null,64,ok,lab));
        denied(()->CloudWire.request("GET",inspect,"",null,64,ok,lab));
        denied(()->CloudWire.request("GET",inspect,account,null,64,()->{
            throw new SecurityException("session changed");
        },path->{throw new AssertionError("transport opened before authorization");}));
        int[] codes={400,401,403,404,409,410,429,503,302};
        String[] result={"invalid","unauthorized","forbidden","missing","conflict","expired","full","unavailable","unavailable"};
        for (int i=0;i<codes.length;i++) {
            status=codes[i];
            try {
                CloudWire.request("GET",read,token,null,64,ok,lab);
                throw new AssertionError("unexpected data");
            } catch (CloudWire.Rejected r) {
                check(r.status==codes[i] && r.code().equals(result[i]) && closed);
            }
        }
        status=200;
        String links=list+"/"+id+"/connections";
        CloudWire.request("POST","/auth/login",null,body,64,ok,lab);
        check(last.getRequestProperty("Authorization")==null && closed);
        denied(()->CloudWire.request("POST","/auth/login",token,body,64,ok,lab));
        denied(()->CloudWire.request("GET","/auth/login",null,null,64,ok,lab));
        denied(()->CloudWire.request("GET",links,null,null,64,ok,lab));
        denied(()->CloudWire.request("GET",links,token,null,64,ok,lab));
        denied(()->CloudWire.request("DELETE",links+"/"+id,token,null,64,ok,lab));
        denied(()->CloudWire.request("POST",links,"ng_"+"g".repeat(43),body,64,ok,lab));
        CloudWire.request("GET",links,account,null,64,ok,lab);
        check(last.getRequestProperty("Authorization").equals("Bearer "+account));
        CloudWire.request("POST",links,account,body,64,ok,lab);
        check(last.getRequestMethod().equals("POST") && closed);
        CloudWire.request("DELETE",links+"/"+id,account,null,64,ok,lab);
        check(last.getRequestMethod().equals("DELETE") && closed);
        System.out.println("PASS "+count+" transport assertions in isolated JVM");
    }
}
