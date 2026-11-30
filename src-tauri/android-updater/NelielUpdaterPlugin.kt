package com.zeroxinsomnia.neliel

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.DataInputStream
import java.io.BufferedInputStream
import java.io.RandomAccessFile
import java.util.zip.GZIPInputStream
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HttpsURLConnection

class NelielUpdateFileProvider : FileProvider()

@InvokeArg
class NelielUpdateArgs { var code: Long = 0; var useDelta: Boolean = false }

@TauriPlugin
class NelielUpdaterPlugin(private val activity: Activity): Plugin(activity) {
    private val downloading = AtomicBoolean(false)
    private val maxBytes = 512L * 1024 * 1024
    private val hosts = setOf("github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com", "github-releases.githubusercontent.com")

    private fun connect(initial: String): HttpsURLConnection {
        var url = URL(initial)
        repeat(6) {
            require(url.protocol == "https" && url.host in hosts) { "Invalid release host" }
            val connection = url.openConnection() as HttpsURLConnection
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 15000
            connection.readTimeout = 45000
            connection.setRequestProperty("User-Agent", "Neliel-Android-Updater")
            val status = connection.responseCode
            if (status in 300..399) {
                val next = connection.getHeaderField("Location")
                connection.disconnect()
                require(!next.isNullOrBlank()) { "Invalid release redirect" }
                url = URL(url, next)
            } else {
                if (status != 200) { connection.disconnect(); error("GitHub HTTP $status") }
                return connection
            }
        }
        error("Too many redirects")
    }

    private fun checksum(url: String): String {
        val conn = connect(url)
        try {
            val text = conn.inputStream.use { input -> 
                val bytes = ByteArray(256)
                var total = 0
                while (total < bytes.size) {
                    val n = input.read(bytes, total, bytes.size-total)
                    if (n < 0) break
                    total += n
                }
                require(total < bytes.size) { "Invalid checksum size" }
                String(bytes, 0, total, Charsets.UTF_8)
            }
            val match = Regex("^([0-9a-fA-F]{64})\\s+Neliel-Android\\.apk\\s*$").matchEntire(text)
            return match?.groupValues?.get(1)?.lowercase() ?: error("Invalid release checksum")
        } finally { conn.disconnect() }
    }

    private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it.toInt() and 255) }
    private fun digest(file: File): String {
        val hash = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(65536)
            while (true) { val n = input.read(buffer); if (n < 0) break; hash.update(buffer,0,n) }
        }
        return hex(hash.digest())
    }

    // Only the signed base APK and fixed repository are inputs. Never execute
    // patch data; reconstruct bytes in cache and verify the full signed target.
    private fun reconstructDelta(baseApk: File, url: String, dest: File, expected: String) {
        require(baseApk.isFile && baseApk.length() in 1..maxBytes) { "APK di partenza non disponibile" }
        val connection = connect(url)
        try {
            require(connection.contentLengthLong <= maxBytes) { "Patch troppo grande" }
            // Bound compressed network bytes as well as reconstructed output.
            val bounded = object : java.io.FilterInputStream(connection.inputStream) {
                var count = 0L
                override fun read(): Int {
                    val n = super.read()
                    if (n >= 0) { count++; require(count <= maxBytes) { "Patch troppo grande" } }
                    return n
                }
                override fun read(b: ByteArray, off: Int, len: Int): Int {
                    val n = super.read(b,off,len)
                    if (n > 0) { count+=n; require(count <= maxBytes) { "Patch troppo grande" } }
                    return n
                }
            }
            DataInputStream(BufferedInputStream(GZIPInputStream(bounded))).use { input ->
                val magic = ByteArray(8).also { input.readFully(it) }
                require(String(magic,Charsets.US_ASCII) == "NELDIF01") { "Formato patch non valido" }
                val baseHash = ByteArray(32).also { input.readFully(it) }
                val targetHash = ByteArray(32).also { input.readFully(it) }
                require(hex(baseHash) == digest(baseApk)) { "La patch non corrisponde alla versione installata" }
                require(hex(targetHash) == expected) { "Checksum della patch non corrispondente" }
                val size = input.readLong()
                require(size in 1..maxBytes) { "Dimensione APK non valida" }
                val hash = MessageDigest.getInstance("SHA-256")
                val buffer = ByteArray(65536)
                var total = 0L
                RandomAccessFile(baseApk,"r").use { old ->
                    dest.outputStream().buffered().use { output ->
                        while (true) {
                            val op = input.readUnsignedByte()
                            if (op == 0) break
                            var remaining = input.readInt().toLong()
                            require(remaining > 0 && remaining <= size-total) { "Record patch non valido" }
                            if (op == 1) {
                                val offset = input.readLong()
                                require(offset >= 0 && offset <= old.length()-remaining) { "Offset patch non valido" }
                                old.seek(offset)
                            } else require(op == 2) { "Record patch sconosciuto" }
                            while (remaining > 0) {
                                val n = minOf(remaining,buffer.size.toLong()).toInt()
                                if (op == 1) old.readFully(buffer,0,n) else input.readFully(buffer,0,n)
                                output.write(buffer,0,n); hash.update(buffer,0,n)
                                total+=n; remaining-=n
                            }
                        }
                    }
                }
                require(total==size && input.read()==-1 && hex(hash.digest())==expected) { "Ricostruzione APK non valida" }
            }
        } finally { connection.disconnect() }
    }

    @Suppress("DEPRECATION")
    private fun version(info: PackageInfo): Long =
        if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()

    @Suppress("DEPRECATION")
    private fun signers(info: PackageInfo): Set<String> {
        val signatures = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures
        return signatures?.map { hex(MessageDigest.getInstance("SHA-256").digest(it.toByteArray())) }?.toSet() ?: emptySet()
    }

    @Suppress("DEPRECATION")
    @Command
    fun installUpdate(invoke: Invoke) {
        val args = invoke.parseArgs(NelielUpdateArgs::class.java)
        val code = args.code
        if (!downloading.compareAndSet(false,true)) { invoke.reject("Aggiornamento già in corso"); return }
        if (!activity.packageManager.canRequestPackageInstalls()) {
            downloading.set(false)
            try {
                activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:" + activity.packageName)))
                invoke.resolve(JSObject().apply { put("status","permission") })
            } catch (e: Exception) { invoke.reject("Android non consente di autorizzare l'installazione: " + e.message) }
            return
        }
        Thread {
            var partial: File? = null
            try {
                val pm = activity.packageManager
                val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
                val installed = pm.getPackageInfo(activity.packageName, flags)
                require(code > version(installed) && code <= 2100000000L) { "La versione non è più recente" }
                val dir = File(activity.cacheDir,"neliel-updates")
                require(dir.exists() || dir.mkdirs()) { "Cache non disponibile" }
                val base = "https://github.com/0xInsomnia/utsuwa/releases/download/neliel-android-$code/"
                val expected = checksum(base+"SHA256SUMS.txt")
                val apk = File(dir,"Neliel-$code.apk")
                var usedDelta = false
                if (!apk.isFile || apk.length() > maxBytes || digest(apk) != expected) {
                    apk.delete()
                    val temp = File(dir,"Neliel-$code.part")
                    partial = temp
                    if (args.useDelta) {
                        val baseApk = File(activity.applicationInfo.sourceDir)
                        reconstructDelta(baseApk,base+"Neliel-from-"+version(installed)+".delta.gz",temp,expected)
                        require(temp.renameTo(apk)) { "Impossibile salvare APK ricostruita" }
                        partial = null
                        usedDelta = true
                    } else {
                    val conn = connect(base+"Neliel-Android.apk")
                    try {
                        require(conn.contentLengthLong <= maxBytes) { "APK troppo grande" }
                        val hash = MessageDigest.getInstance("SHA-256")
                        var total = 0L
                        conn.inputStream.use { input ->
                            temp.outputStream().use { output ->
                                val buffer=ByteArray(65536)
                                while (true) {
                                    val n=input.read(buffer); if(n<0) break
                                    total+=n
                                    require(total<=maxBytes) { "APK troppo grande" }
                                    hash.update(buffer,0,n); output.write(buffer,0,n)
                                }
                            }
                        }
                        require(hex(hash.digest())==expected) { "SHA-256 non corrispondente" }
                        require(temp.renameTo(apk)) { "Impossibile salvare APK" }
                        partial = null
                    } finally { conn.disconnect() }
                    }
                }
                val archive = pm.getPackageArchiveInfo(apk.absolutePath,flags) ?: error("APK non valido")
                require(archive.packageName==activity.packageName && version(archive)==code) { "Package o versione non corrispondente" }
                val trusted = signers(installed)
                require(trusted.isNotEmpty() && trusted==signers(archive)) { "Firma APK diversa da quella installata" }
                dir.listFiles()?.filter { it != apk }?.forEach { it.delete() }
                activity.runOnUiThread {
                    try {
                        val uri = FileProvider.getUriForFile(activity, activity.packageName+".nelielupdates",apk)
                        val intent=Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        activity.startActivity(intent)
                        invoke.resolve(JSObject().apply { put("status","installer"); put("delta",usedDelta) })
                    } catch(e: Exception) { invoke.reject(e.message ?: "Installazione non disponibile") }
                    finally { downloading.set(false) }
                }
            } catch(e: Exception) {
                partial?.delete()
                downloading.set(false)
                invoke.reject(e.message ?: "Aggiornamento non riuscito")
            }
        }.start()
    }
}
