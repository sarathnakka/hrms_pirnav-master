package com.pirnav.attendancenetwork

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class AttendanceNetworkEvidenceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AttendanceNetworkEvidence")

    AsyncFunction("getNetworkEvidence") {
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("vpnOrProxyDetected" to null, "transport" to "unknown")
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_NETWORK_STATE) != PackageManager.PERMISSION_GRANTED) {
        return@AsyncFunction mapOf("vpnOrProxyDetected" to null, "transport" to "unknown")
      }

      val connectivity = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        ?: return@AsyncFunction mapOf("vpnOrProxyDetected" to null, "transport" to "unknown")
      val network = connectivity.activeNetwork
        ?: return@AsyncFunction mapOf("vpnOrProxyDetected" to null, "transport" to "unknown")
      val capabilities = connectivity.getNetworkCapabilities(network)
        ?: return@AsyncFunction mapOf("vpnOrProxyDetected" to null, "transport" to "unknown")

      val isVpn = capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
      val transport = when {
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
        else -> "unknown"
      }
      val proxy = connectivity.defaultProxy ?: connectivity.getLinkProperties(network)?.httpProxy
      val detected = when {
        isVpn || proxy != null -> true
        capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN) && transport != "unknown" -> false
        else -> null
      }
      mapOf(
        "vpnOrProxyDetected" to detected,
        "transport" to if (isVpn) { if (transport == "unknown") "vpn" else "$transport+vpn" } else transport
      )
    }
  }
}
