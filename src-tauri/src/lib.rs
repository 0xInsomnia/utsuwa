#[cfg(any(desktop, target_os = "android"))]
use tauri::Manager;

#[cfg(desktop)]
#[tauri::command]
fn show_overlay(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("overlay") {
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
fn toggle_overlay(app: tauri::AppHandle) -> Result<bool, String> {
    if let Some(window) = app.get_webview_window("overlay") {
        let visible = window.is_visible().map_err(|e| e.to_string())?;
        if visible {
            window.hide().map_err(|e| e.to_string())?;
            Ok(false)
        } else {
            window.show().map_err(|e| e.to_string())?;
            window.set_focus().map_err(|e| e.to_string())?;
            Ok(true)
        }
    } else {
        Err("Overlay window not found".to_string())
    }
}

#[cfg(target_os = "android")]
#[tauri::command]
async fn install_neliel_update(app: tauri::AppHandle, code: u64, use_delta: Option<bool>) -> Result<serde_json::Value, String> {
    if code < 1000000 || code > 2100000000 {
        return Err("Invalid update version".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let handle = app.state::<tauri::plugin::PluginHandle<tauri::Wry>>();
        handle.run_mobile_plugin::<serde_json::Value>("installUpdate", serde_json::json!({"code": code, "useDelta": use_delta.unwrap_or(false)}))
            .map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(target_os = "android")]
    let builder = builder
        .plugin(tauri::plugin::Builder::<tauri::Wry, ()>::new("neliel-updates")
            .setup(|app, api| {
                let handle = api.register_android_plugin("com.zeroxinsomnia.neliel", "NelielUpdaterPlugin")?;
                app.manage(handle);
                Ok(())
            }).build())
        .invoke_handler(tauri::generate_handler![install_neliel_update]);

    // Tauri's desktop updater remains separate from the native Android installer.
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());

    // WebKitGTK denies getUserMedia unless the app answers the permission request,
    // so voice input never worked on Linux. Mac and Windows keep their own prompts.
    #[cfg(target_os = "linux")]
    let builder = builder.on_permission_request(|_, kind| match kind {
        tauri::webview::PermissionKind::Microphone => tauri::webview::PermissionResponse::Allow,
        _ => tauri::webview::PermissionResponse::Default,
    });

    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![show_overlay, toggle_overlay]);

    builder
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
