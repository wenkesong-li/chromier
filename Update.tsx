import React, { useEffect, useState, useRef } from "react";
import { Download, RefreshCw, Monitor } from "lucide-react";

export function useUpdater(api: any, call: any) {
  const [auto, setAuto] = useState(
    localStorage.getItem("update-auto") !== "off",
  );
  const [latest, release] = useState(""),
    [msg, status] = useState(""),
    [busy, setBusy] = useState(false);
  const [progress, value] = useState<number | null>(null);
  const lock = useRef(false);
  async function check(manual = true) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    if (manual) status("正在检查正式版…");
    try {
      const result = await call("checkUpdate");
      release(result.newer ? result.version : "");
      status(result.newer ? "发现新版本 v" + result.version : "已是最新正式版");
      localStorage.setItem("update-checked", String(Date.now()));
    } catch {
      if (manual) status("未能验证更新，请检查网络或稍后再试。");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    api.on("updateProgress", (p) => {
      if (p.verified) {
        status("校验通过，正在准备安装…");
        value(100);
        return;
      }
      value(p.total ? Math.floor((p.bytes * 100) / p.total) : null);
      status("已下载 " + (p.bytes / 1048576).toFixed(1) + " MB");
    });
  }, []);
  useEffect(() => {
    if (!auto) return;
    const checkDue = () => {
      if (
        Date.now() - Number(localStorage.getItem("update-checked") || 0) >=
        86400000
      )
        check(false);
    };
    const t = setTimeout(checkDue, 12000),
      timer = setInterval(checkDue, 3600000);
    return () => {
      clearTimeout(t);
      clearInterval(timer);
    };
  }, [auto]);
  async function install() {
    if (lock.current || !latest) return;
    lock.current = true;
    setBusy(true);
    status("正在验证更新并下载…");
    value(0);
    try {
      await call("installUpdate", latest);
    } catch (e) {
      status("更新未完成 · " + e.message);
    } finally {
      value(null);
      lock.current = false;
      setBusy(false);
    }
  }
  return {
    auto,
    setAuto,
    check,
    install,
    busy,
    latest,
    msg,
    progress,
    async repair() {
      try {
        await call("shortcuts");
        status("已检查桌面和开始菜单快捷方式");
      } catch (e) {
        status(e.message);
      }
    },
  };
}
export function Update({ u, kind }: any) {
  const [confirm, set] = useState(false);
  const zip = kind === "windows-x64.zip";
  return (
    <div className="updater">
      <div className="row">
        <b className="grow">
          版本更新 ·{" "}
          {zip
            ? "Windows ZIP"
            : kind === "windows-x64.msi"
              ? "Windows MSI"
              : "Mac ARM64"}
        </b>
        <button
          disabled={u.busy}
          onClick={() => {
            set(false);
            u.check();
          }}
        >
          <RefreshCw className={u.busy ? "spin" : ""} />
          检查更新
        </button>
      </div>
      <label className="row">
        <input
          type="checkbox"
          checked={u.auto}
          onChange={(e) => {
            localStorage.setItem(
              "update-auto",
              e.target.checked ? "on" : "off",
            );
            u.setAuto(e.target.checked);
          }}
        />
        自动检查正式版，安装前确认
      </label>
      {u.msg && <small role="status">{u.msg}</small>}
      {u.progress !== null && <progress max="100" value={u.progress} />}
      {u.latest &&
        !u.busy &&
        (confirm ? (
          <>
            <small>
              关闭所有环境后继续。程序会备份配置、安装更新并重启，未保存的修改可能丢失。
            </small>
            <div className="row">
              <button onClick={() => set(false)}>取消</button>
              <button
                className="primary"
                onClick={() => {
                  set(false);
                  u.install();
                }}
              >
                确认下载并安装
              </button>
            </div>
          </>
        ) : (
          <button className="primary" onClick={() => set(true)}>
            <Download />
            更新至 v{u.latest}
          </button>
        ))}
      {zip && (
        <button onClick={u.repair}>
          <Monitor />
          修复桌面和开始菜单快捷方式
        </button>
      )}
    </div>
  );
}
