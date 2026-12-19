package com.example.blackbook;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MessengerPlugin.class);
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(MessageCapturePlugin.class);
        registerPlugin(ChatNotifyPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
