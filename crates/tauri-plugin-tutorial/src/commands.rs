use tauri::State;

use crate::store::{Error, Store, TutorialState};

#[tauri::command]
pub async fn load(store: State<'_, Store>) -> Result<TutorialState, Error> {
    Ok(store.get())
}

#[tauri::command]
pub async fn save(store: State<'_, Store>, state: TutorialState) -> Result<(), Error> {
    store.set(state)
}

#[tauri::command]
pub async fn reset(store: State<'_, Store>) -> Result<TutorialState, Error> {
    store.reset()
}
