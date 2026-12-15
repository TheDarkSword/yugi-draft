use std::path::PathBuf;

use tauri::{AppHandle, Manager, State};

use super::{catalog, ready};
use crate::{
    draft::cubes::{self, CubeKey},
    error::{AppError, AppResult},
    images::queue::Priority,
    sync::AppState,
    tutorial::{self, Sandbox, SandboxNames, SandboxStage},
};

/// Opens the practice profile the tutorial works on, prepared for the given stage.
#[tauri::command]
pub async fn tutorial_sandbox(
    app: AppHandle,
    state: State<'_, AppState>,
    until: SandboxStage,
    names: SandboxNames,
) -> AppResult<Sandbox> {
    let user = ready(state.user())?;
    let catalog = catalog(&state).await?;
    let (profile_id, deck_id) = user.write(|tx| tutorial::open(tx, &catalog, until, &names))?;
    if let Some(images) = state.images() {
        images.prioritize(tutorial::showcase_cards(), Priority::Owned);
        if until == SandboxStage::Draft {
            let goat = user.read(|conn| cubes::get(conn, &CubeKey::Fixed("goat".into())))?;
            images.prioritize(goat.cards, Priority::Owned);
        }
    }
    Ok(Sandbox {
        profile_id,
        deck_id,
        showcase: showcase_file(&app).await?.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub async fn tutorial_sandbox_close(state: State<'_, AppState>) -> AppResult<()> {
    if ready(state.user())?.write(tutorial::close)? {
        state.prioritize_profile_images();
    }
    Ok(())
}

/// The showcase box as a file, so the import chapter reads it exactly like a real export.
async fn showcase_file(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|err| AppError::NotFound(format!("data folder ({err})")))?
        .join("tutorial");
    let path = dir.join("draft.ydk");
    if tokio::fs::read_to_string(&path).await.ok().as_deref() != Some(tutorial::SHOWCASE) {
        tokio::fs::create_dir_all(&dir).await?;
        tokio::fs::write(&path, tutorial::SHOWCASE).await?;
    }
    Ok(path)
}
