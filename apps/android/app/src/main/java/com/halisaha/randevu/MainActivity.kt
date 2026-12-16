package com.halisaha.randevu

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.Toolbar

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar
    private lateinit var errorContainer: LinearLayout
    private lateinit var errorDetailText: TextView
    private lateinit var errorUrlText: TextView

    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var hasMainFrameError = false

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = fileUploadCallback ?: return@registerForActivityResult
        fileUploadCallback = null

        val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
        callback.onReceiveValue(uris)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val toolbar: Toolbar = findViewById(R.id.toolbar)
        setSupportActionBar(toolbar)

        webView = findViewById(R.id.webView)
        progressBar = findViewById(R.id.progressBar)
        errorContainer = findViewById(R.id.errorContainer)
        errorDetailText = findViewById(R.id.errorDetailText)
        errorUrlText = findViewById(R.id.errorUrlText)

        findViewById<Button>(R.id.btnRetry).setOnClickListener {
            loadBaseUrl()
        }
        findViewById<Button>(R.id.btnChangeServer).setOnClickListener {
            showServerUrlDialog()
        }

        configureWebView()
        setupBackNavigation()

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            val deepLinkUrl = resolveDeepLinkFromIntent(intent)
            if (deepLinkUrl != null) {
                loadTargetUrl(deepLinkUrl)
            } else {
                loadBaseUrl()
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        resolveDeepLinkFromIntent(intent)?.let { loadTargetUrl(it) }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menuInflater.inflate(R.menu.main_menu, menu)
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        return when (item.itemId) {
            R.id.action_home -> {
                loadBaseUrl()
                true
            }
            R.id.action_refresh -> {
                hideError()
                webView.reload()
                true
            }
            R.id.action_server_url -> {
                showServerUrlDialog()
                true
            }
            else -> super.onOptionsItemSelected(item)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        with(webView.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            useWideViewPort = true
            loadWithOverviewMode = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            allowFileAccess = false
            allowContentAccess = true
            mixedContentMode = if (BuildConfig.DEBUG) {
                WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            } else {
                WebSettings.MIXED_CONTENT_NEVER_ALLOW
            }
            userAgentString = "$userAgentString HalisahaAndroidApp/${BuildConfig.VERSION_NAME}"
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (newProgress in 1..99) {
                    progressBar.visibility = View.VISIBLE
                    progressBar.progress = newProgress
                } else {
                    progressBar.visibility = View.GONE
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                fileUploadCallback?.onReceiveValue(null)
                fileUploadCallback = filePathCallback

                val intent = fileChooserParams?.createIntent() ?: return false
                return try {
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: ActivityNotFoundException) {
                    fileUploadCallback = null
                    Toast.makeText(
                        this@MainActivity,
                        R.string.external_app_not_found,
                        Toast.LENGTH_SHORT
                    ).show()
                    false
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                hasMainFrameError = false
                hideError()
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                CookieManager.getInstance().flush()
                if (!hasMainFrameError) {
                    hideError()
                }
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false

                if (ServerUrlPolicy.isExternalIntentUri(uri)) {
                    openExternalUri(uri)
                    return true
                }

                if (ServerUrlPolicy.isAllowedWebNavigation(uri, BuildConfig.DEBUG)) {
                    return false
                }

                return true
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    hasMainFrameError = true
                    val failedUrl = request.url?.toString() ?: getServerUrl()
                    val reason = error?.description?.toString() ?: getString(R.string.error_subtitle)
                    showError(failedUrl, reason)
                }
            }
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (webView.canGoBack() && errorContainer.visibility != View.VISIBLE) {
                        webView.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        )
    }

    private fun openExternalUri(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, R.string.external_app_not_found, Toast.LENGTH_SHORT).show()
        }
    }

    private fun loadBaseUrl() {
        loadTargetUrl(getServerUrl())
    }

    private fun loadTargetUrl(url: String) {
        hasMainFrameError = false
        hideError()
        webView.loadUrl(url)
    }

    private fun resolveDeepLinkFromIntent(intent: Intent?): String? {
        val data = intent?.data ?: return null
        return ServerUrlPolicy.resolveDeepLinkUrl(
            deepLinkUri = data,
            baseServerUrl = getServerUrl(),
            allowCleartext = BuildConfig.DEBUG
        )
    }

    private fun showError(failedUrl: String, reason: String) {
        errorDetailText.text = getString(R.string.error_subtitle) + "\n(" + reason + ")"
        errorUrlText.text = failedUrl
        errorContainer.visibility = View.VISIBLE
        webView.visibility = View.GONE
    }

    private fun hideError() {
        errorContainer.visibility = View.GONE
        webView.visibility = View.VISIBLE
    }

    private fun getServerUrl(): String {
        val prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
        val saved = prefs.getString(KEY_SERVER_URL, null)
        return saved ?: BuildConfig.DEFAULT_APP_URL
    }

    private fun saveServerUrl(url: String) {
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
            .edit()
            .putString(KEY_SERVER_URL, url)
            .apply()
    }

    private fun showServerUrlDialog() {
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val pad = (20 * resources.displayMetrics.density).toInt()
            setPadding(pad, pad / 2, pad, 0)
        }

        val input = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            hint = getString(R.string.dialog_server_hint)
            setText(getServerUrl())
            setSelection(text.length)
        }

        val helpText = TextView(this).apply {
            text = getString(R.string.dialog_server_help)
            textSize = 12f
            setPadding(0, (12 * resources.displayMetrics.density).toInt(), 0, 0)
        }

        container.addView(input)
        container.addView(helpText)

        AlertDialog.Builder(this)
            .setTitle(R.string.dialog_server_title)
            .setView(container)
            .setPositiveButton(R.string.dialog_save) { _, _ ->
                when (
                    val result = ServerUrlPolicy.normalizeAndValidate(
                        input.text.toString(),
                        allowCleartext = BuildConfig.DEBUG
                    )
                ) {
                    is ServerUrlValidationResult.Valid -> {
                        saveServerUrl(result.normalizedUrl)
                        loadBaseUrl()
                    }
                    is ServerUrlValidationResult.Invalid -> {
                        Toast.makeText(this, result.errorResId, Toast.LENGTH_LONG).show()
                    }
                }
            }
            .setNeutralButton(R.string.dialog_reset_default) { _, _ ->
                saveServerUrl(BuildConfig.DEFAULT_APP_URL)
                loadBaseUrl()
            }
            .setNegativeButton(R.string.dialog_cancel, null)
            .show()
    }

    companion object {
        private const val PREFS_NAME = "halisaha_android_prefs"
        private const val KEY_SERVER_URL = "server_url"
    }
}
