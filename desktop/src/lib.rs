mod banner_cache;
mod calendar_sync;
mod lan_sync;
mod tvcs_commands;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .manage(tvcs_commands::WatcherState::default())
        .manage(tvcs_commands::IndexCacheState::default())
        .manage(lan_sync::LanSyncState::default());

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            use tauri::window::Color;
            use tauri::{Manager, Theme};

            if let Some(window) = app.get_webview_window("main") {
                let bg = match window.theme() {
                    Ok(Theme::Dark) => Color(0x19, 0x19, 0x19, 0xff),
                    _ => Color(0xff, 0xff, 0xff, 0xff),
                };
                let _ = window.set_background_color(Some(bg));
            }
            Ok(())
        });

    builder
        .invoke_handler(tauri::generate_handler![
            tvcs_commands::tvcs_capture,
            tvcs_commands::tvcs_capture_file,
            tvcs_commands::tvcs_history,
            tvcs_commands::tvcs_file_history,
            tvcs_commands::tvcs_read_blob,
            tvcs_commands::tvcs_diff_blobs,
            tvcs_commands::tvcs_diff_texts,
            tvcs_commands::tvcs_restore_file,
            tvcs_commands::tvcs_restore_snapshot,
            tvcs_commands::tvcs_undo,
            tvcs_commands::tvcs_gc,
            tvcs_commands::tvcs_stats,
            tvcs_commands::tvcs_verify,
            tvcs_commands::vault_index_sync,
            tvcs_commands::vault_index_update_file,
            tvcs_commands::vault_index_remove_file,
            tvcs_commands::vault_index_manifest,
            tvcs_commands::vault_index_search,
            tvcs_commands::vault_index_links,
            tvcs_commands::vault_index_graph,
            tvcs_commands::vault_index_graph_binary,
            tvcs_commands::vault_index_tags,
            tvcs_commands::vault_index_stats,
            tvcs_commands::vault_read_file_native,
            tvcs_commands::vault_read_files_batch_native,
            tvcs_commands::vault_write_file_native,
            tvcs_commands::vault_create_file_native,
            tvcs_commands::vault_rename_move_native,
            tvcs_commands::vault_delete_entry_native,
            tvcs_commands::vault_list_folders_native,
            tvcs_commands::vault_watch_start,
            tvcs_commands::vault_watch_stop,
            tvcs_commands::db_query_view_native,
            tvcs_commands::db_eval_formula_batch_native,
            tvcs_commands::db_parse_csv_native,
            tvcs_commands::graph_layout_barnes_hut,
            tvcs_commands::canvas_extract_summary,
            tvcs_commands::markdown_analyze_native,
            tvcs_commands::asset_store_dedup_native,
            tvcs_commands::vault_list_app_vaults,
            tvcs_commands::vault_create_app_vault,
            tvcs_commands::vault_list_dir_native,
            tvcs_commands::vault_mkdir_native,
            tvcs_commands::vault_stat_native,
            tvcs_commands::vault_read_bytes_native,
            tvcs_commands::vault_write_bytes_native,
            tvcs_commands::check_latest_mobile_release,
            banner_cache::banner_cache_get,
            banner_cache::banner_cache_put,
            banner_cache::banner_cache_delete,
            calendar_sync::fetch_ical_feed,
            lan_sync::lan_sync_start,
            lan_sync::lan_sync_stop,
            lan_sync::lan_sync_get_state,
            lan_sync::lan_sync_now,
            lan_sync::lan_sync_set_draft_pending,
            lan_sync::lan_sync_create_pairing,
            lan_sync::lan_sync_cancel_pairing,
            lan_sync::lan_sync_pair,
            lan_sync::lan_sync_remove_peer,
            lan_sync::lan_sync_rename_device,
            lan_sync::lan_sync_default_root,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Threadboard");
}
