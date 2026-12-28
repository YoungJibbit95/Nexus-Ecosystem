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
        System.out.println("PASS "+count+" transport assertions in isolated JVM");
    }
}
