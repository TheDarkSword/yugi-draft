use tauri::State;

use super::ready;
use crate::{
    error::AppResult,
    profiles::{
        BackupReason,
        profile::{self, Profile, ProfileKind},
    },
    sync::AppState,
};

#[tauri::command]
pub async fn profiles_list(state: State<'_, AppState>) -> AppResult<Vec<Profile>> {
    Ok(ready(state.user())?.read(profile::list)?)
}

#[tauri::command]
pub async fn profile_create(
    state: State<'_, AppState>,
    name: String,
    kind: ProfileKind,
    banlist: Option<String>,
) -> AppResult<Profile> {
    let user = ready(state.user())?;
    let id = user.write(|tx| match kind {
        ProfileKind::Progression => profile::create(tx, &name, banlist.as_deref()),
        ProfileKind::Draft => profile::create_draft(tx, &name),
    })?;
    state.prioritize_profile_images();
    Ok(user.read(|conn| profile::get(conn, id))?)
}

#[tauri::command]
pub async fn profile_rename(state: State<'_, AppState>, id: u32, name: String) -> AppResult<()> {
    Ok(ready(state.user())?.write(|tx| profile::rename(tx, id, &name))?)
}

#[tauri::command]
pub async fn profile_set_archived(
    state: State<'_, AppState>,
    id: u32,
    archived: bool,
) -> AppResult<()> {
    Ok(ready(state.user())?.write(|tx| profile::set_archived(tx, id, archived))?)
}

#[tauri::command]
pub async fn profile_delete(state: State<'_, AppState>, id: u32) -> AppResult<()> {
    let user = ready(state.user())?;
    user.backup(BackupReason::DeleteProfile)?;
    Ok(user.write(|tx| profile::delete(tx, id))?)
}

#[tauri::command]
pub async fn profile_activate(state: State<'_, AppState>, id: u32) -> AppResult<()> {
    ready(state.user())?.write(|tx| profile::activate(tx, id))?;
    state.prioritize_profile_images();
    Ok(())
}
