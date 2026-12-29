package com.youngjibbit95.nexus;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override protected void onCreate(android.os.Bundle state) {
        registerPlugin(NexusCloudPlugin.class);
        super.onCreate(state);
    }
}
