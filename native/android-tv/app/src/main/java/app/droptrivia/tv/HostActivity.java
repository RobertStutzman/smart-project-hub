package app.droptrivia.tv;

import android.app.Activity;
import android.os.Bundle;
import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

public final class HostActivity extends Activity {
    private WebView game;
    private LinearLayout errorPanel;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.rgb(15, 15, 20));
        setContentView(frame);

        try {
            game = new WebView(this);
        } catch (RuntimeException unavailable) {
            frame.addView(message("This TV doesn’t have a compatible web component for the test build."));
            return;
        }
        frame.addView(game, new FrameLayout.LayoutParams(-1, -1));
        game.setFocusable(true);
        game.setFocusableInTouchMode(true);
        game.setBackgroundColor(Color.rgb(15, 15, 20));
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(game, false);

        errorPanel = new LinearLayout(this);
        errorPanel.setOrientation(LinearLayout.VERTICAL);
        errorPanel.setGravity(Gravity.CENTER);
        errorPanel.setBackgroundColor(Color.rgb(15, 15, 20));
        errorPanel.addView(message("Beat the Drop couldn’t reach the host screen. Check the TV’s internet connection."));
        Button retry = new Button(this);
        retry.setText("Try again");
        retry.setOnClickListener(view -> openHost());
        errorPanel.addView(retry);
        frame.addView(errorPanel, new FrameLayout.LayoutParams(-1, -1));
        errorPanel.setVisibility(View.GONE);

        game.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request.isForMainFrame() && !HostOrigin.navigationAllowed(request.getUrl().toString())) {
                    Toast.makeText(HostActivity.this, "External links are not opened in this TV test.", Toast.LENGTH_SHORT).show();
                    return true;
                }
                return false;
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showError(retry);
            }

            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse error) {
                if (request.isForMainFrame()) showError(retry);
            }
        });
        if (state == null || game.restoreState(state) == null) openHost();
        else game.requestFocus();
    }

    private TextView message(String text) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextColor(Color.WHITE);
        view.setTextSize(24);
        view.setGravity(Gravity.CENTER);
        view.setPadding(40, 24, 40, 24);
        return view;
    }

    private void showError(Button retry) {
        if (errorPanel == null) return;
        errorPanel.setVisibility(View.VISIBLE);
        retry.requestFocus();
    }

    private void openHost() {
        errorPanel.setVisibility(View.GONE);
        game.loadUrl(HostOrigin.START_URL);
        game.requestFocus();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        if (game != null) game.saveState(state);
        super.onSaveInstanceState(state);
    }

    @Override public void onBackPressed() {
        if (game != null && game.canGoBack() && errorPanel.getVisibility() != View.VISIBLE) game.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (game != null) game.destroy();
        super.onDestroy();
    }
}
