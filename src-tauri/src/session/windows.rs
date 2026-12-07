use std::ffi::{OsStr, OsString};
use std::fs::File;
use std::io;
use std::mem::{size_of, size_of_val};
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::path::Path;
use std::ptr::{null, null_mut};
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{
    DUPLICATE_SAME_ACCESS, DuplicateHandle, ERROR_FILE_NOT_FOUND, ERROR_INSUFFICIENT_BUFFER,
    ERROR_INVALID_PARAMETER, ERROR_NO_MORE_FILES, ERROR_PATH_NOT_FOUND, HANDLE,
    INVALID_HANDLE_VALUE, WAIT_OBJECT_0, WAIT_TIMEOUT,
};
use windows_sys::Win32::Globalization::{CSTR_EQUAL, CompareStringOrdinal};
use windows_sys::Win32::Storage::FileSystem::{
    FILE_ID_INFO, FILE_READ_ATTRIBUTES, FileIdInfo, GetFileInformationByHandleEx,
};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::JobObjects::*;
use windows_sys::Win32::System::Threading::*;

use crate::launch::LaunchPlan;

pub(super) struct Tree(OwnedHandle);

impl Tree {
    pub(super) fn start(plan: &LaunchPlan, output: File) -> io::Result<Self> {
        let application = wide_z(plan.executable.as_os_str())?;
        let cwd = wide_z(plan.cwd.as_os_str())?;
        let mut command = command_line(plan)?;
        let environment = environment_block(&plan.environment)?;

        // The job handle stays in the launcher. Closing its last handle stops all members.
        let job = owned(unsafe { CreateJobObjectW(null(), null()) })?;
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        checked(unsafe {
            SetInformationJobObject(
                job.as_raw_handle(),
                JobObjectExtendedLimitInformation,
                (&raw const limits).cast(),
                size_of_val(&limits) as u32,
            )
        })?;

        let input = inherited_copy(&File::open("NUL")?)?;
        let log = inherited_copy(&output)?;
        let jobs = [job.as_raw_handle()];
        let handles = [input.as_raw_handle(), log.as_raw_handle()];
        let mut attributes = Attributes::new(&jobs, &handles)?;
        let mut startup = STARTUPINFOEXW::default();
        startup.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
        startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        startup.StartupInfo.hStdInput = handles[0];
        startup.StartupInfo.hStdOutput = handles[1];
        startup.StartupInfo.hStdError = handles[1];
        startup.lpAttributeList = attributes.pointer();
        let mut child = PROCESS_INFORMATION::default();
        checked(unsafe {
            CreateProcessW(
                application.as_ptr(),
                command.as_mut_ptr(),
                null(),
                null(),
                1,
                CREATE_NO_WINDOW | EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT,
                environment.as_ptr().cast(),
                cwd.as_ptr(),
                &startup.StartupInfo,
                &mut child,
            )
        })?;
        // CreateProcessW returned two new handles. Job accounting covers the entire tree.
        unsafe {
            drop(OwnedHandle::from_raw_handle(child.hThread));
            drop(OwnedHandle::from_raw_handle(child.hProcess));
        }
        Ok(Self(job))
    }

    pub(super) fn active(&self) -> io::Result<bool> {
        let mut info = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
        checked(unsafe {
            QueryInformationJobObject(
                self.0.as_raw_handle(),
                JobObjectBasicAccountingInformation,
                (&raw mut info).cast(),
                size_of_val(&info) as u32,
                null_mut(),
            )
        })?;
        Ok(info.ActiveProcesses != 0)
    }

    pub(super) fn stop(&self) -> io::Result<()> {
        checked(unsafe { TerminateJobObject(self.0.as_raw_handle(), 1) })?;
        let deadline = Instant::now() + Duration::from_secs(5);
        while self.active()? {
            if Instant::now() >= deadline {
                return Err(io::Error::new(
                    io::ErrorKind::TimedOut,
                    "The session is still stopping.",
                ));
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        Ok(())
    }
}

fn checked(success: i32) -> io::Result<()> {
    if success == 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

fn owned(handle: HANDLE) -> io::Result<OwnedHandle> {
    if handle.is_null() || handle == INVALID_HANDLE_VALUE {
        Err(io::Error::last_os_error())
    } else {
        // Each caller supplies a new handle from a handle-creating Windows function.
        Ok(unsafe { OwnedHandle::from_raw_handle(handle) })
    }
}

fn inherited_copy(file: &File) -> io::Result<OwnedHandle> {
    let process = unsafe { GetCurrentProcess() };
    let mut copy = null_mut();
    checked(unsafe {
        DuplicateHandle(
            process,
            file.as_raw_handle(),
            process,
            &mut copy,
            0,
            1,
            DUPLICATE_SAME_ACCESS,
        )
    })?;
    owned(copy)
}

// Windows keeps pointers to the handle arrays until DeleteProcThreadAttributeList.
struct Attributes<'a> {
    storage: Vec<usize>,
    _values: std::marker::PhantomData<&'a [HANDLE]>,
}

impl<'a> Attributes<'a> {
    fn new(jobs: &'a [HANDLE], handles: &'a [HANDLE]) -> io::Result<Self> {
        let mut bytes = 0;
        unsafe { InitializeProcThreadAttributeList(null_mut(), 2, 0, &mut bytes) };
        let err = io::Error::last_os_error();
        if err.raw_os_error() != Some(ERROR_INSUFFICIENT_BUFFER as i32) {
            return Err(err);
        }
        let mut storage = vec![0usize; bytes.div_ceil(size_of::<usize>())];
        checked(unsafe {
            InitializeProcThreadAttributeList(storage.as_mut_ptr().cast(), 2, 0, &mut bytes)
        })?;
        let mut list = Self {
            storage,
            _values: std::marker::PhantomData,
        };
        for (attribute, values) in [
            (PROC_THREAD_ATTRIBUTE_JOB_LIST, jobs),
            (PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handles),
        ] {
            checked(unsafe {
                UpdateProcThreadAttribute(
                    list.pointer(),
                    0,
                    attribute as usize,
                    values.as_ptr().cast(),
                    size_of_val(values),
                    null_mut(),
                    null(),
                )
            })?;
        }
        Ok(list)
    }

    fn pointer(&mut self) -> LPPROC_THREAD_ATTRIBUTE_LIST {
        self.storage.as_mut_ptr().cast()
    }
}

impl Drop for Attributes<'_> {
    fn drop(&mut self) {
        unsafe { DeleteProcThreadAttributeList(self.pointer()) };
    }
}

fn wide_z(text: &OsStr) -> io::Result<Vec<u16>> {
    let mut units: Vec<_> = text.encode_wide().collect();
    if units.contains(&0) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "A session parameter contains NUL.",
        ));
    }
    units.push(0);
    Ok(units)
}

fn command_line(plan: &LaunchPlan) -> io::Result<Vec<u16>> {
    let mut command = Vec::new();
    for arg in std::iter::once(plan.executable.as_os_str())
        .chain(plan.args.iter().map(OsString::as_os_str))
    {
        if !command.is_empty() {
            command.push(b' ' as u16);
        }
        command.push(b'"' as u16);
        let mut slashes = 0;
        // Before a quote, double the backslashes. Escape each literal quote as well.
        for unit in arg.encode_wide() {
            match unit {
                0 => {
                    return Err(io::Error::new(
                        io::ErrorKind::InvalidInput,
                        "A session argument contains NUL.",
                    ));
                }
                92 => slashes += 1,
                _ => {
                    let count = if unit == b'"' as u16 {
                        2 * slashes + 1
                    } else {
                        slashes
                    };
                    command.extend(std::iter::repeat_n(b'\\' as u16, count));
                    command.push(unit);
                    slashes = 0;
                }
            }
        }
        command.extend(std::iter::repeat_n(b'\\' as u16, 2 * slashes));
        command.push(b'"' as u16);
    }
    command.push(0);
    Ok(command)
}

fn environment_block(entries: &[(OsString, OsString)]) -> io::Result<Vec<u16>> {
    let mut entries = entries
        .iter()
        .map(|(key, value)| Ok((wide_z(key)?, wide_z(value)?)))
        .collect::<io::Result<Vec<_>>>()?;
    entries.sort_by(|(left, _), (right, _)| {
        let result = unsafe { CompareStringOrdinal(left.as_ptr(), -1, right.as_ptr(), -1, 1) };
        result.cmp(&CSTR_EQUAL)
    });
    let mut block = Vec::new();
    for (key, value) in entries {
        block.extend_from_slice(&key[..key.len() - 1]);
        block.push(b'=' as u16);
        block.extend(value);
    }
    if block.is_empty() {
        block.push(0);
    }
    block.push(0);
    Ok(block)
}

pub(super) fn external(executable: &Path) -> io::Result<bool> {
    let snapshot = owned(unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) })?;
    let mut entry = PROCESSENTRY32W {
        dwSize: size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut selected = None;
    let mut found = unsafe { Process32FirstW(snapshot.as_raw_handle(), &mut entry) };
    while found != 0 {
        let len = entry
            .szExeFile
            .iter()
            .position(|&unit| unit == 0)
            .unwrap_or(entry.szExeFile.len());
        if OsString::from_wide(&entry.szExeFile[..len]).eq_ignore_ascii_case("larp.exe")
            && let Some(candidate) = process_file_id(entry.th32ProcessID)?
        {
            if selected.is_none() {
                // A new installation can have an empty target while another runtime is in use.
                // Check the candidate first so an inaccessible image still blocks the operation.
                selected = match file_id(executable) {
                    Ok(id) => Some(id),
                    Err(error)
                        if matches!(
                            error.raw_os_error().map(|code| code as u32),
                            Some(ERROR_FILE_NOT_FOUND | ERROR_PATH_NOT_FOUND)
                        ) =>
                    {
                        None
                    }
                    Err(error) => return Err(error),
                };
            }
            if selected == Some(candidate) {
                return Ok(true);
            }
        }
        found = unsafe { Process32NextW(snapshot.as_raw_handle(), &mut entry) };
    }
    let error = io::Error::last_os_error();
    if error.raw_os_error() == Some(ERROR_NO_MORE_FILES as i32) {
        Ok(false)
    } else {
        Err(error)
    }
}

fn process_file_id(pid: u32) -> io::Result<Option<(u64, [u8; 16])>> {
    let process = match owned(unsafe {
        OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
            0,
            pid,
        )
    }) {
        Err(error) if error.raw_os_error() == Some(ERROR_INVALID_PARAMETER as i32) => {
            return Ok(None);
        }
        result => result?,
    };
    let mut path = vec![0u16; 32768];
    let mut len = path.len() as u32;
    let identity = checked(unsafe {
        QueryFullProcessImageNameW(process.as_raw_handle(), 0, path.as_mut_ptr(), &mut len)
    })
    .and_then(|()| file_id(Path::new(&OsString::from_wide(&path[..len as usize]))));
    // A snapshot can outlive a process. Only ignore identity errors after a confirmed exit.
    match unsafe { WaitForSingleObject(process.as_raw_handle(), 0) } {
        WAIT_OBJECT_0 => Ok(None),
        WAIT_TIMEOUT => identity.map(Some),
        _ => Err(io::Error::last_os_error()),
    }
}

fn file_id(path: &Path) -> io::Result<(u64, [u8; 16])> {
    let file = File::options()
        .access_mode(FILE_READ_ATTRIBUTES)
        .open(path)?;
    let mut info = FILE_ID_INFO::default();
    checked(unsafe {
        GetFileInformationByHandleEx(
            file.as_raw_handle(),
            FileIdInfo,
            (&raw mut info).cast(),
            size_of_val(&info) as u32,
        )
    })?;
    Ok((info.VolumeSerialNumber, info.FileId.Identifier))
}
