package com.halisaha.randevu

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerUrlPolicyTest {

    @Test
    fun `normalizeAndValidate accepts https and strips trailing slash`() {
        val result = ServerUrlPolicy.normalizeAndValidate("  https://randevu.halisaha.com/  ", allowCleartext = false)
        assertEquals(ServerUrlValidationResult.Valid("https://randevu.halisaha.com"), result)
    }

    @Test
    fun `normalizeAndValidate rejects public http in release mode`() {
        val result = ServerUrlPolicy.normalizeAndValidate("http://randevu.halisaha.com", allowCleartext = false)
        assertEquals(ServerUrlValidationResult.Invalid(R.string.https_required_release), result)
    }

    @Test
    fun `normalizeAndValidate allows local http hosts in release mode`() {
        val result = ServerUrlPolicy.normalizeAndValidate("http://10.0.2.2:3000/", allowCleartext = false)
        assertEquals(ServerUrlValidationResult.Valid("http://10.0.2.2:3000"), result)
    }

    @Test
    fun `normalizeAndValidate allows lan http in debug mode`() {
        val result = ServerUrlPolicy.normalizeAndValidate("http://192.168.1.42:3000", allowCleartext = true)
        assertEquals(ServerUrlValidationResult.Valid("http://192.168.1.42:3000"), result)
    }

    @Test
    fun `normalizeAndValidate rejects empty and unsafe schemes`() {
        assertEquals(
            ServerUrlValidationResult.Invalid(R.string.invalid_url_message),
            ServerUrlPolicy.normalizeAndValidate("   ", allowCleartext = true)
        )
        assertEquals(
            ServerUrlValidationResult.Invalid(R.string.invalid_url_message),
            ServerUrlPolicy.normalizeAndValidate("javascript:alert(1)", allowCleartext = true)
        )
        assertEquals(
            ServerUrlValidationResult.Invalid(R.string.invalid_url_message),
            ServerUrlPolicy.normalizeAndValidate("file:///etc/passwd", allowCleartext = true)
        )
    }

    @Test
    fun `isExternalIntentUrl detects supported external schemes`() {
        assertTrue(ServerUrlPolicy.isExternalIntentUrl("tel:+905551112233"))
        assertTrue(ServerUrlPolicy.isExternalIntentUrl("mailto:destek@halisaha.com"))
        assertTrue(ServerUrlPolicy.isExternalIntentUrl("whatsapp://send?phone=905551112233"))
        assertTrue(ServerUrlPolicy.isExternalIntentUrl("geo:41.0082,28.9784"))
        assertTrue(ServerUrlPolicy.isExternalIntentUrl("intent://open#Intent;end"))
        assertFalse(ServerUrlPolicy.isExternalIntentUrl("https://randevu.halisaha.com"))
    }

    @Test
    fun `isAllowedWebNavigation enforces https in release and blocks unsafe schemes`() {
        assertTrue(ServerUrlPolicy.isAllowedWebNavigation("https://randevu.halisaha.com/saha", allowCleartext = false))
        assertFalse(ServerUrlPolicy.isAllowedWebNavigation("http://randevu.halisaha.com/saha", allowCleartext = false))
        assertTrue(ServerUrlPolicy.isAllowedWebNavigation("http://10.0.2.2:3000/saha", allowCleartext = false))
        assertFalse(ServerUrlPolicy.isAllowedWebNavigation("javascript:void(0)", allowCleartext = true))
        assertFalse(ServerUrlPolicy.isAllowedWebNavigation("file:///android_asset/index.html", allowCleartext = true))
    }

    @Test
    fun `resolveDeepLinkUrl maps halisaha scheme and validates https links`() {
        val base = "https://randevu.halisaha.com"
        assertEquals(
            "https://randevu.halisaha.com/rezervasyon/123?tab=detay",
            ServerUrlPolicy.resolveDeepLinkUrl(
                "halisaha://rezervasyon/123?tab=detay",
                base,
                allowCleartext = false
            )
        )
        assertEquals(
            "https://randevu.halisaha.com/tesisler",
            ServerUrlPolicy.resolveDeepLinkUrl(
                "https://randevu.halisaha.com/tesisler",
                base,
                allowCleartext = false
            )
        )
        assertNull(
            ServerUrlPolicy.resolveDeepLinkUrl(
                "http://randevu.halisaha.com/tesisler",
                base,
                allowCleartext = false
            )
        )
        assertNull(
            ServerUrlPolicy.resolveDeepLinkUrl(
                "javascript:alert(1)",
                base,
                allowCleartext = true
            )
        )
    }
}
