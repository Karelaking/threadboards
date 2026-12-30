use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

fn temp_dir(name: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("tb-vm-cli-{name}-{nanos}"));
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn run(args: &[&str], stdin: &str) -> String {
    let output = Command::new(env!("CARGO_BIN_EXE_version-manager"))
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .and_then(|mut child| {
            child.stdin.take().unwrap().write_all(stdin.as_bytes())?;
            child.wait_with_output()
        })
        .expect("failed to run version-manager");
    assert!(
        output.status.success(),
        "command {:?} failed: {}",
        args,
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8(output.stdout).unwrap()
}

#[test]
fn cli_end_to_end() {
    let dir = temp_dir("e2e");
    let vault = dir.to_string_lossy().to_string();

    let rec = run(
        &[
            "record",
            &vault,
            "Notes/Alpha.md",
            "--vault-id",
            "cli-vault",
            "--label",
            "First",
        ],
        "# Alpha\n",
    );
    assert!(rec.contains("\"hash\""), "expected JSON entry: {rec}");
    assert!(rec.contains("First"));

    let list = run(
        &["list", &vault, "Notes/Alpha.md", "--vault-id", "cli-vault"],
        "",
    );
    let entries: serde_json::Value = serde_json::from_str(&list).unwrap();
    let hash = entries[0]["hash"].as_str().unwrap().to_string();
    assert_eq!(entries.as_array().unwrap().len(), 1);

    assert_eq!(
        run(&["read", &vault, &hash, "--vault-id", "cli-vault"], ""),
        "# Alpha\n"
    );
    assert!(
        run(
            &[
                "record",
                &vault,
                "Notes/Alpha.md",
                "--vault-id",
                "cli-vault"
            ],
            "# Beta\n"
        )
        .trim()
            == "throttled"
    );
    assert!(run(
        &[
            "force-add",
            &vault,
            "Notes/Alpha.md",
            "--vault-id",
            "cli-vault",
            "--label",
            "Before restore"
        ],
        "# Alpha\n"
    )
    .contains("Before restore"));

    run(
        &[
            "rename",
            &vault,
            "Notes/Alpha.md",
            "Notes/Beta.md",
            "--vault-id",
            "cli-vault",
        ],
        "",
    );
    let renamed: serde_json::Value = serde_json::from_str(&run(
        &["list", &vault, "Notes/Beta.md", "--vault-id", "cli-vault"],
        "",
    ))
    .unwrap();
    assert_eq!(renamed.as_array().unwrap().len(), 2);

    let verify = run(&["verify", &vault, "--vault-id", "cli-vault", "--json"], "");
    let report: serde_json::Value = serde_json::from_str(&verify).unwrap();
    assert_eq!(report["versions"], 2);
    assert_eq!(report["unexpected_files"].as_array().unwrap().len(), 0);

    let input = dir.join("plain.txt");
    let sealed = dir.join("sealed.bin");
    let opened = dir.join("opened.txt");
    fs::write(&input, "secret payload\n").unwrap();
    run(
        &[
            "seal",
            &vault,
            &input.to_string_lossy(),
            &sealed.to_string_lossy(),
        ],
        "",
    );
    assert!(!fs::read(&sealed)
        .unwrap()
        .windows(6)
        .any(|w| w == b"secret"));
    run(
        &[
            "open",
            &vault,
            &sealed.to_string_lossy(),
            &opened.to_string_lossy(),
        ],
        "",
    );
    assert_eq!(fs::read_to_string(&opened).unwrap(), "secret payload\n");

    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64;
    run(
        &[
            "prune",
            &vault,
            "--vault-id",
            "cli-vault",
            "--keep-days",
            "7",
            "--now-ms",
            &(now_ms + 30 * 86_400_000).to_string(),
        ],
        "",
    );
    let after: serde_json::Value = serde_json::from_str(&run(
        &["list", &vault, "Notes/Beta.md", "--vault-id", "cli-vault"],
        "",
    ))
    .unwrap();
    assert_eq!(after.as_array().unwrap().len(), 0);
    let report: serde_json::Value = serde_json::from_str(&run(
        &["verify", &vault, "--vault-id", "cli-vault", "--json"],
        "",
    ))
    .unwrap();
    assert_eq!(report["versions"], 0);
    assert_eq!(report["unexpected_files"].as_array().unwrap().len(), 0);
}

#[test]
fn cli_reads_typescript_fixture() {
    let fixture = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/ts-vault");
    let vault = fixture.to_string_lossy().to_string();
    let list = run(
        &[
            "list",
            &vault,
            "Notes/Alpha.md",
            "--vault-id",
            "fixture-vault",
        ],
        "",
    );
    let entries: serde_json::Value = serde_json::from_str(&list).unwrap();
    assert_eq!(entries.as_array().unwrap().len(), 2);
    let hash = entries[0]["hash"].as_str().unwrap();
    let content = run(&["read", &vault, hash, "--vault-id", "fixture-vault"], "");
    assert!(content.contains("Second version, edited by hand."));
    assert!(run(&["verify", &vault, "--vault-id", "fixture-vault"], "")
        .contains("4 encrypted version(s)"));
}
