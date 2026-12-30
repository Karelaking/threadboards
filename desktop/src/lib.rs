mod tvcs_commands;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            tvcs_commands::tvcs_capture,
            tvcs_commands::tvcs_capture_file,
            tvcs_commands::tvcs_history,
            tvcs_commands::tvcs_file_history,
            tvcs_commands::tvcs_read_blob,
            tvcs_commands::tvcs_diff_blobs,
            tvcs_commands::tvcs_restore_file,
            tvcs_commands::tvcs_restore_snapshot,
            tvcs_commands::tvcs_undo,
            tvcs_commands::tvcs_gc,
            tvcs_commands::tvcs_stats,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Threadboard");
}
