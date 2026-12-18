import { useRef, useState } from 'react';
import { Camera, FolderOpen, Loader2, LogOut, Mail, Moon, Sun, UserCheck, UserPlus, Users } from 'lucide-react';
import Avatar from './Avatar';
import { useTheme } from '../context/ThemeContext';
import { apiRequest } from '../lib/api';

const NAV_ITEMS = [
  { id: 'messages', label: 'Messages', icon: Mail },
  { id: 'groups', label: 'Groups', icon: Users },
  { id: 'people', label: 'People', icon: UserCheck },
  { id: 'requests', label: 'Requests', icon: UserPlus },
  { id: 'files', label: 'Files', icon: FolderOpen },
];

export default function NavRail({
  currentUser,
  connected,
  activeSection,
  onSelectSection,
  chatCount,
  requestCount = 0,
  onAvatarUpdated,
  onLogout,
}) {
  const { resolvedScheme, toggleTheme } = useTheme();
  const isDark = resolvedScheme === 'dark';
  const avatarInputRef = useRef(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState('');

  async function handleAvatarChange(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setAvatarError('');
    setUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append('avatar', file);
      const data = await apiRequest('/users/avatar', {
        method: 'POST',
        body: formData,
      });
      if (data?.avatar_url) {
        onAvatarUpdated?.(data.avatar_url);
      }
    } catch (err) {
      setAvatarError(err?.message ?? 'Avatar upload failed');
    } finally {
      setUploadingAvatar(false);
    }
  }

  return (
    <nav
      aria-label="Primary navigation"
      className="flex h-full w-60 shrink-0 flex-col justify-between bg-[var(--bg-rail)] px-4 py-6 text-slate-300"
    >
      <div>
        {/* Brand */}
        <div className="mb-9 flex items-center gap-3 px-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-sm font-extrabold text-[#180927] shadow-sm">
            PC
          </div>
          <span className="text-lg font-bold tracking-tight text-white">Chat</span>
        </div>

        {/* Navigation Links */}
        <ul className="space-y-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelectSection(item.id)}
                  className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    active
                      ? 'bg-white/12 text-white shadow-sm'
                      : 'text-slate-400 hover:bg-white/6 hover:text-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </span>
                  {item.id === 'messages' && chatCount > 0 && (
                    <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 text-[11px] font-bold text-[#180927]">
                      {chatCount}
                    </span>
                  )}
                  {item.id === 'requests' && requestCount > 0 && (
                    <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-bold text-white">
                      {requestCount}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Bottom Controls + Current User */}
      <div className="space-y-3">
        {avatarError && (
          <div role="alert" className="rounded-xl bg-rose-500/20 px-3 py-2 text-[11px] text-rose-200">
            {avatarError}
          </div>
        )}
        <button
          type="button"
          onClick={toggleTheme}
          className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/8 hover:text-white"
        >
          {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-purple-300" />}
          <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>
        </button>

        <div className="flex items-center justify-between gap-2 rounded-2xl bg-white/6 px-3 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={handleAvatarChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              disabled={uploadingAvatar}
              title="Change profile picture"
              aria-label="Change profile picture"
              className="group relative shrink-0 rounded-full focus:outline-none"
            >
              <Avatar
                name={currentUser?.username}
                src={currentUser?.avatar_url}
                color={currentUser?.avatar_color}
                isOnline={connected}
                size="sm"
              />
              <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/55 opacity-0 transition group-hover:opacity-100">
                {uploadingAvatar ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                ) : (
                  <Camera className="h-3.5 w-3.5 text-white" />
                )}
              </span>
            </button>

            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-white">{currentUser?.username}</p>
              <p className="truncate text-[11px] text-slate-400">
                {uploadingAvatar ? 'Uploading...' : connected ? 'Click pic to edit' : 'Connecting...'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            title="Sign Out"
            aria-label="Sign Out"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-500/20 hover:text-rose-300"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </nav>
  );
}
