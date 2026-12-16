package com.halisaha.randevu

import android.net.Uri
import java.net.URI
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
            URI(trimmed)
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
        return isExternalIntentUrl(uri.toString())
    }

    fun isExternalIntentUrl(rawUrl: String): Boolean {
        val scheme = rawUrl.substringBefore(':', "").lowercase(Locale.ROOT)
        return scheme in EXTERNAL_SCHEMES || scheme == "intent"
    }

    fun isAllowedWebNavigation(uri: Uri, allowCleartext: Boolean): Boolean {
        return isAllowedWebNavigation(uri.toString(), allowCleartext)
    }

    fun isAllowedWebNavigation(rawUrl: String, allowCleartext: Boolean): Boolean {
        val uri = try {
            URI(rawUrl)
        } catch (_: Exception) {
            return false
        }
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return false
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        return when (scheme) {
            "https" -> true
            "http" -> allowCleartext || host in LOCAL_HOSTS
            else -> false
        }
    }

    fun resolveDeepLinkUrl(
        deepLinkUri: Uri,
        baseServerUrl: String,
        allowCleartext: Boolean
    ): String? {
        return resolveDeepLinkUrl(deepLinkUri.toString(), baseServerUrl, allowCleartext)
    }

    fun resolveDeepLinkUrl(
        rawDeepLink: String,
        baseServerUrl: String,
        allowCleartext: Boolean
    ): String? {
        val uri = try {
            URI(rawDeepLink)
        } catch (_: Exception) {
            return null
        }
        val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return null
        return when (scheme) {
            "https", "http" -> {
                if (isAllowedWebNavigation(rawDeepLink, allowCleartext)) {
                    rawDeepLink
                } else {
                    null
                }
            }
            "halisaha" -> {
                val base = baseServerUrl.trimEnd('/')
                val hostPart = uri.host?.takeIf { it.isNotBlank() }
                val pathPart = uri.rawPath?.takeIf { it.isNotBlank() } ?: ""
                val queryPart = uri.rawQuery?.let { "?$it" } ?: ""
                val relativePath = buildString {
                    if (hostPart != null) {
                        append("/")
                        append(hostPart)
                    }
                    append(pathPart)
                    append(queryPart)
                }.ifEmpty { "/" }
                "$base$relativePath"
            }
            else -> null
        }
    }
}
