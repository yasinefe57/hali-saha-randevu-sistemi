package com.halisaha.randevu

import android.content.Intent
import android.net.Uri
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.isDisplayed
import androidx.test.espresso.matcher.ViewMatchers.withId
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MainActivityE2ETest {

    @Test
    fun launchesMainActivityAndDisplaysWebView() {
        ActivityScenario.launch(MainActivity::class.java).use {
            onView(withId(R.id.webView)).check(matches(isDisplayed()))
        }
    }

    @Test
    fun handlesHalisahaDeepLinkIntent() {
        val intent = Intent(
            Intent.ACTION_VIEW,
            Uri.parse("halisaha://rezervasyon/test-id"),
            ApplicationProvider.getApplicationContext(),
            MainActivity::class.java
        )
        ActivityScenario.launch<MainActivity>(intent).use {
            onView(withId(R.id.webView)).check(matches(isDisplayed()))
        }
    }
}
