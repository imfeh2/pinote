use std::{
    fs,
    io::{self, Write},
    path::Path,
};
use tempfile::Builder;

#[cfg(test)]
pub fn test_directory() -> tempfile::TempDir {
    let executable = std::env::current_exe().unwrap();
    tempfile::tempdir_in(executable.parent().unwrap()).unwrap()
}

pub fn replace_file(path: &Path, content: &[u8]) -> io::Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "File path has no parent"))?;
    fs::create_dir_all(parent)?;
    let mut file = Builder::new().make_in(parent, |path| {
        let mut options = fs::OpenOptions::new();
        options.read(true).write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        options.open(path)
    })?;
    file.write_all(content)?;
    file.as_file().sync_all()?;
    fs::rename(file.path(), path)?;
    file.disable_cleanup(true);
    Ok(())
}

/// 原子替换用户便签文件，写入后同步到磁盘并尽量保留原文件权限位
pub fn replace_user_file(path: &Path, content: &[u8]) -> io::Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "File path has no parent"))?;
    fs::create_dir_all(parent)?;
    let existing_permissions = fs::metadata(path).ok().map(|meta| meta.permissions());
    let mut file = Builder::new().make_in(parent, |path| {
        let mut options = fs::OpenOptions::new();
        options.read(true).write(true).create_new(true);
        options.open(path)
    })?;
    file.write_all(content)?;
    if let Some(permissions) = existing_permissions {
        file.as_file().set_permissions(permissions)?;
    }
    file.as_file().sync_all()?;
    fs::rename(file.path(), path)?;
    file.disable_cleanup(true);
    Ok(())
}
