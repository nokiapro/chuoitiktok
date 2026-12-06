import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AppData, Person, User } from '../types';
import { fetchSheetData } from '../services/sheet';
import {
  getImageUrl,
  getViewUrl,
  downloadImage,
  downloadImagesSeparate,
} from '../utils/drive';

const ADVANCE_URL =
  'https://script.google.com/macros/s/AKfycbxUNg0PfFTIH-N4Dir6Zs6BzSlCcnDeJ5yknjiGwhTUEL5rkBOKHeGZyOjNWVp5EycP/exec';
const STORAGE_KEY = 'streak-user-secret';

export default function Viewer() {
  const [data, setData] = useState<AppData | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [advancing, setAdvancing] = useState(false);
  const [advancingId, setAdvancingId] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
    phase: 'fetch' | 'save';
  } | null>(null);

  const [secretInput, setSecretInput] = useState('');
  const [loginError, setLoginError] = useState('');

  const applyUser = (all: AppData, selected: User) => {
    setUser(selected);
    setPeople(all.people.filter((p) => p.userId === selected.id));
    setData(all);
    setLastUpdated(new Date());
  };

  const loadData = async (currentUser?: User | null) => {
    setLoading(true);
    setError('');
    try {
      const result = await fetchSheetData();
      setData(result);

      const active = currentUser || user;
      if (active) {
        const matched = result.users.find((u) => u.secret === active.secret);
        if (matched) {
          applyUser(result, matched);
        } else {
          setUser(null);
          setPeople([]);
          localStorage.removeItem(STORAGE_KEY);
        }
      }
      setLastUpdated(new Date());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Lỗi tải dữ liệu');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const boot = async () => {
      setLoading(true);
      try {
        const result = await fetchSheetData();
        setData(result);

        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const matched = result.users.find((u) => u.secret === saved);
          if (matched) {
            applyUser(result, matched);
          } else {
            localStorage.removeItem(STORAGE_KEY);
          }
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : 'Lỗi tải dữ liệu');
      } finally {
        setLoading(false);
      }
    };
    boot();
  }, []);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    if (!data) {
      setLoginError('Chưa tải được dữ liệu Sheet');
      return;
    }
    const matched = data.users.find((u) => u.secret === secretInput.trim());
    if (!matched) {
      setLoginError('Secret không đúng');
      return;
    }
    localStorage.setItem(STORAGE_KEY, matched.secret);
    applyUser(data, matched);
    setSecretInput('');
  };

  const handleLogout = () => {
    localStorage.removeItem(STORAGE_KEY);
    setUser(null);
    setPeople([]);
    setInfo('');
    setProgress(null);
  };

  const callAdvance = async (params: Record<string, string>) => {
    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`${ADVANCE_URL}?${qs}`, {
      method: 'GET',
      redirect: 'follow',
    });
    const text = await res.text();
    let json: {
      ok?: boolean;
      error?: string;
      message?: string;
      updated?: number;
    };
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(
        'Phản hồi từ script không hợp lệ. Cập nhật & deploy lại Apps Script.'
      );
    }
    if (!json.ok) {
      throw new Error(json.error || 'Không thể tăng ngày');
    }
    return json;
  };

  const handleAdvance = async () => {
    if (advancing || !user) return;
    if (
      !confirm(
        `Tăng +1 ngày cho tất cả streak của "${user.name}" và lưu vào Sheet?`
      )
    ) {
      return;
    }

    setAdvancing(true);
    setError('');
    setInfo('');

    try {
      const json = await callAdvance({
        action: 'advance',
        secret: user.secret,
        user_id: user.id,
      });
      setInfo(json.message || `Đã tăng +1 cho ${json.updated ?? ''} người`);
      await loadData(user);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Lỗi khi tăng ngày');
    } finally {
      setAdvancing(false);
    }
  };

  const handleAdvanceOne = async (person: Person) => {
    if (!user || advancing || advancingId) return;
    if (
      !confirm(
        `Tăng +1 ngày cho "${person.name}" (${person.currentDay} → ${person.currentDay + 1})?`
      )
    ) {
      return;
    }

    setAdvancingId(person.id);
    setError('');
    setInfo('');

    try {
      const json = await callAdvance({
        action: 'advance_one',
        secret: user.secret,
        user_id: user.id,
        person_id: person.id,
      });
      setInfo(
        json.message ||
          `Đã tăng +1 cho ${person.name}: ngày ${person.currentDay + 1}`
      );
      await loadData(user);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Lỗi khi tăng ngày');
    } finally {
      setAdvancingId(null);
    }
  };

  const handleDownloadOne = async (
    fileId: string,
    day: number,
    name: string
  ) => {
    setDownloading(true);
    setError('');
    setInfo('');
    setProgress(null);
    try {
      await downloadImage(fileId, `ngay_${day}_${name}`);
      setInfo('Đã tải 1 ảnh');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Không tải được ảnh');
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadAll = async () => {
    if (!data || downloading) return;
    setDownloading(true);
    setError('');
    setInfo('');
    setProgress(null);
    try {
      const items = people
        .map((p) => {
          const fileId = data.images[String(p.currentDay)];
          if (!fileId) return null;
          return {
            fileId,
            filename: `ngay_${p.currentDay}_${p.name}`,
          };
        })
        .filter((x): x is { fileId: string; filename: string } => !!x);

      if (items.length === 0) {
        setInfo('Không có ảnh nào để tải');
        return;
      }

      const { saved, failed } = await downloadImagesSeparate(
        items,
        (done, total, phase) => {
          setProgress({ done, total, phase });
        }
      );

      if (failed.length) {
        setError(`Thiếu ${failed.length} ảnh: ${failed.join(', ')}`);
      }
      setInfo(`Đã tải ${saved}/${items.length} ảnh`);
      setProgress(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Lỗi khi tải ảnh');
      setProgress(null);
    } finally {
      setDownloading(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="viewer">
        <div className="loading-state">
          <div className="spinner" />
          <p>Đang tải dữ liệu...</p>
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="viewer">
        <div className="error-state">
          <p>{error}</p>
          <button className="btn primary" onClick={() => loadData()}>
            Thử lại
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="viewer">
        <div className="login-card">
          <h1>Streak</h1>
          <p className="login-desc">Nhập secret để xem streak của bạn</p>
          <form onSubmit={handleLogin} className="login-form">
            <input
              type="password"
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              placeholder="Secret"
              autoFocus
              required
            />
            {loginError && <p className="login-error">{loginError}</p>}
            <button type="submit" className="btn primary full">
              Đăng nhập
            </button>
          </form>
        </div>
      </div>
    );
  }

  const images = data?.images || {};
  const availableCount = people.filter(
    (p) => images[String(p.currentDay)]
  ).length;
  const progressPct = progress
    ? Math.round((progress.done / progress.total) * 100)
    : 0;
  const busy = loading || advancing || !!advancingId || downloading;

  const progressPortal =
    progress &&
    createPortal(
      <div className="progress-fixed" role="status" aria-live="polite">
        <div className="progress-card">
          <div className="progress-top">
            <span>
              {progress.phase === 'fetch' ? 'Đang lấy ảnh' : 'Đang lưu ảnh'}{' '}
              {progress.done}/{progress.total}
            </span>
            <span>{progressPct}%</span>
          </div>
          <div className="progress-bar">
            <div
              className="progress-fill"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>,
      document.body
    );

  return (
    <div className={`viewer has-bottom-bar${progress ? ' has-progress' : ''}`}>
      {progressPortal}

      <header className="viewer-header">
        <div className="header-left">
          <h1>Streak</h1>
          <p className="subtitle">
            {user.name}
            {lastUpdated && (
              <span className="last-updated">
                {' '}
                · {lastUpdated.toLocaleTimeString('vi-VN')}
              </span>
            )}
          </p>
        </div>

        <div className="viewer-actions desktop-actions">
          <button
            className="btn"
            onClick={() => loadData(user)}
            disabled={busy}
          >
            {loading ? 'Đang tải...' : 'Làm mới'}
          </button>
          <button
            className="btn primary"
            onClick={handleAdvance}
            disabled={busy}
          >
            {advancing ? 'Đang lưu...' : 'Nâng +1 tất cả'}
          </button>
          {availableCount > 0 && (
            <button
              className="btn accent"
              onClick={handleDownloadAll}
              disabled={downloading}
            >
              {downloading ? 'Đang tải...' : `Tải (${availableCount})`}
            </button>
          )}
          <button className="btn ghost" onClick={handleLogout}>
            Thoát
          </button>
        </div>
      </header>

      {(error || info) && (
        <div className="status-stack">
          {error && <div className="banner-error">{error}</div>}
          {info && <div className="banner-info">{info}</div>}
        </div>
      )}

      {people.length === 0 ? (
        <div className="empty-state">
          <p>Bạn chưa có streak nào.</p>
          <p className="muted">
            Thêm dòng vào tab <b>People</b> với USER_ID = <b>{user.id}</b>
          </p>
        </div>
      ) : (
        <div className="list">
          {people.map((person, index) => {
            const fileId = images[String(person.currentDay)];
            const isThisAdvancing = advancingId === person.id;
            return (
              <div
                key={person.id}
                className={`list-item ${fileId ? 'has-image' : ''}`}
                style={{ animationDelay: `${index * 40}ms` }}
              >
                <div className="list-thumb">
                  {fileId ? (
                    <a
                      href={getViewUrl(fileId)}
                      target="_blank"
                      rel="noreferrer"
                      className="thumb-link"
                    >
                      <img
                        src={getImageUrl(fileId)}
                        alt={`Ngày ${person.currentDay}`}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src =
                            'https://placehold.co/120x120/16161d/555?text=—';
                        }}
                      />
                    </a>
                  ) : (
                    <div className="thumb-empty">
                      <span>—</span>
                    </div>
                  )}
                </div>

                <div className="list-body">
                  <div className="list-top">
                    <span className="person-name">{person.name}</span>
                    <span className="day-chip">Ngày {person.currentDay}</span>
                  </div>
                  <div className="list-meta">
                    {fileId ? 'Có ảnh' : 'Chưa có ảnh'}
                  </div>
                </div>

                <div className="list-actions">
                  <button
                    className="btn small primary"
                    disabled={busy}
                    onClick={() => handleAdvanceOne(person)}
                    title="Nâng +1 ngày"
                  >
                    {isThisAdvancing ? '...' : '+1'}
                  </button>
                  {fileId ? (
                    <>
                      <button
                        className="btn small"
                        disabled={downloading}
                        onClick={() =>
                          handleDownloadOne(
                            fileId,
                            person.currentDay,
                            person.name
                          )
                        }
                      >
                        Tải
                      </button>
                      <a
                        className="btn small"
                        href={getViewUrl(fileId)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Mở
                      </a>
                    </>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <nav className="bottom-bar" aria-label="Thao tác nhanh">
        <button
          className="btn"
          onClick={() => loadData(user)}
          disabled={busy}
        >
          {loading ? '...' : 'Làm mới'}
        </button>
        <button
          className="btn primary"
          onClick={handleAdvance}
          disabled={busy}
        >
          {advancing ? '...' : '+1 tất cả'}
        </button>
        <button
          className="btn accent"
          onClick={handleDownloadAll}
          disabled={downloading || availableCount === 0}
        >
          {downloading ? '...' : `Tải (${availableCount})`}
        </button>
        <button className="btn ghost" onClick={handleLogout}>
          Thoát
        </button>
      </nav>
    </div>
  );
}
