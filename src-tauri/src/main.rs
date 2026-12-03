//! Desktop entry point. Hides the console window on Windows release builds.

// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    buildbuddy_lib::run();
}

