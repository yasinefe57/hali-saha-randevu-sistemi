package com.halisaha.randevu

import android.net.Uri
import java.util.Locale

sealed class ServerUrlValidationResult {
    data class Valid(val normalizedUrl: String) : ServerUrlValidationResult()
    data class Invalid(val errorResId: Int) : ServerUrlValidationResult()
}

object ServerUrlPolicy {
    private val EXTERNAL_SCHEMES = setOf("tel", "mailto", "geo", "whatsapp", "sms")
    private val LOCAL_HOSTS = setOf("localhost", "127.0.0.1", "10.0.2.2")

    fun normalizeAndValidate(rawInput: String, allowCleartext: Boolean): ServerUrlValidationResult {
        val trimmed = rawInput.trim().trimEnd('/')
        if (trimmed.isEmpty()) {
            return ServerUrlValidationResult.Invalid(R.string.invalid_url_message)
        }

        val uri = try {
            Uri.parse(trimmed)
        } catch (_: Exception) {
            return ServerUrlValidationResult.Invalid(R.string.invalid_url_message)
        }

        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return ServerUrlValidationResult.Invalid(
            R.string.invalid_url_message
        )
        val host = uri.host?.lowercase(Locale.ROOT) ?: return ServerUrlValidationResult.Invalid(
            R.string.invalid_url_message
        )

        if (scheme != "http" && scheme != "https") {
            return ServerUrlValidationResult.Invalid(R.string.invalid_url_message)
        }

        if (scheme == "http" && !allowCleartext && host !in LOCAL_HOSTS) {
            return ServerUrlValidationResult.Invalid(R.string.https_required_release)
        }

        return ServerUrlValidationResult.Valid(trimmed)
    }

    fun isExternalIntentUri(uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return false
        return scheme in EXTERNAL_SCHEMES || scheme == "intent"
    }

    fun isAllowedWebNavigation(uri: Uri, allowCleartext: Boolean): Boolean {
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return false
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        return when (scheme) {
            "https" -> true
            "http" -> allowCleartext || host in LOCAL_HOSTS
            else -> false
        }
    }
}
