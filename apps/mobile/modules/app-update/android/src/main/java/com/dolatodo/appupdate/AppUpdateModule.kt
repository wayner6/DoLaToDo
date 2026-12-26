package com.dolatodo.appupdate

import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class InvalidApkException :
    CodedException("The downloaded file is not a valid package of this app")

/** 打开系统安装界面。没有安装权限时，系统会先引导用户开启。 */
class AppUpdateModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("AppUpdate")

        AsyncFunction("install") { fileUri: String ->
            val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
            val file = File(Uri.parse(fileUri).path ?: throw InvalidApkException())
            // 包名相同时，系统会要求签名也和已安装的软件一致；包名不同会被当成另一个软件，必须拒绝
            val apk = context.packageManager.getPackageArchiveInfo(file.path, 0)
            if (apk?.packageName != context.packageName) throw InvalidApkException()

            // 由 expo-file-system 提供，允许读取缓存目录
            val authority = "${context.packageName}.FileSystemFileProvider"
            val intent = Intent(Intent.ACTION_VIEW)
                .setDataAndType(
                    FileProvider.getUriForFile(context, authority, file),
                    "application/vnd.android.package-archive",
                )
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        }
    }
}
