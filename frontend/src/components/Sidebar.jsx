import { useState } from 'react';
import { LogOut, MessageSquare, Paperclip, Search, UserPlus, Users } from 'lucide-react';
import Avatar from './Avatar';
import ThemeToggle from './ThemeToggle';

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function Sidebar({
  currentUser,
  connected,
  conversations,
  users,
  activeConversationId,
  onSelectConversation,
  onSelectUser,
  onOpenNewGroup,
  onLogout,
}) {
  const [tab, setTab] = useState('chats');
  const [search, setSearch] = useState('');

  const query = search.trim().toLowerCase();

  const filteredConversations = (conversations ?? []).filter((c) => {
    if (!query) return true;
    if (c?.is_group) {
      return (c?.name ?? '').toLowerCase().includes(query);
    }
    const other = (c?.members ?? []).find((m) => m.id !== currentUser?.id);
    return (other?.username ?? '').toLowerCase().includes(query);
  });

  const filteredUsers = (users ?? []).filter((u) => {
    if (!query) return true;
    return (
      (u?.username ?? '').toLowerCase().includes(query) ||
      (u?.email ?? '').toLowerCase().includes(query)
    );
  });

  return (
    <aside className="flex h-full w-full flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] backdrop-blur-xl md:w-80 lg:w-96">
      {/* Top User Bar */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar name={currentUser.username} color={currentUser.avatar_color} isOnline={connected} />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">{currentUser.username}</h2>
            <p className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connected ? 'bg-emerald-500' : 'bg-amber-400 animate-pulse'
                }`}
              />
              {connected ? 'Online' : 'Connecting...'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <ThemeToggle />
          <button
            type="button"
            onClick={onOpenNewGroup}
            title="New Group Chat"
            aria-label="New Group Chat"
            className="rounded-xl p-2 text-[var(--text-secondary)] transition hover:bg-[var(--brand-soft)] hover:text-[var(--brand-text)]"
          >
            <UserPlus className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={onLogout}
            title="Sign Out"
            aria-label="Sign Out"
            className="rounded-xl p-2 text-[var(--text-secondary)] transition hover:bg-rose-500/15 hover:text-rose-500"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Search & Tabs */}
      <div className="space-y-3 border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === 'chats' ? 'Search conversations...' : 'Search people to chat...'}
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-2 pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none transition focus:border-indigo-500"
          />
        </div>

        <div className="grid grid-cols-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1">
          <button
            type="button"
            onClick={() => setTab('chats')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
              tab === 'chats'
                ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Chats ({conversations.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('people')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
              tab === 'people'
                ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            People ({users.length})
          </button>
        </div>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {tab === 'chats' ? (
          filteredConversations.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
              <div className="mb-3 rounded-2xl bg-[var(--bg-hover)] p-3 text-[var(--text-secondary)]">
                <MessageSquare className="h-6 w-6" />
              </div>
              <p className="text-sm font-medium text-[var(--text-primary)]">No conversations yet</p>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Switch to{' '}
                <button type="button" onClick={() => setTab('people')} className="font-medium text-indigo-500 underline">
                  People
                </button>{' '}
                and select a user to start chatting!
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {filteredConversations.map((conv) => {
                const other = !conv?.is_group
                  ? (conv?.members ?? []).find((m) => m.id !== currentUser?.id)
                  : null;
                const displayName = conv?.is_group ? conv?.name : other?.username ?? 'Direct Chat';
                const isOnline = !conv?.is_group && Boolean(other?.is_online);
                const isActive = conv?.id === activeConversationId;
                const lastMsg = conv?.last_message;

                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition ${
                      isActive
                        ? 'bg-[var(--bg-active)] ring-1 ring-[var(--ring-active)]'
                        : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Avatar
                      name={displayName}
                      color={other?.avatar_color}
                      isGroup={conv.is_group}
                      isOnline={isOnline}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{displayName}</p>
                        {lastMsg && (
                          <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">
                            {formatTime(lastMsg.created_at)}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-[var(--text-secondary)]">
                        {lastMsg ? (
                          <>
                            {conv.is_group && (
                              <span className="font-medium text-[var(--text-primary)]">{lastMsg.sender_name}:</span>
                            )}
                            {lastMsg.file_url && !lastMsg.content ? (
                              <span className="inline-flex items-center gap-1 text-indigo-500">
                                <Paperclip className="h-3 w-3" />
                                {lastMsg.file_name || 'Attachment'}
                              </span>
                            ) : (
                              <span className="truncate">{lastMsg.content}</span>
                            )}
                          </>
                        ) : (
                          <span className="italic text-[var(--text-muted)]">
                            {conv.is_group ? `${conv.members.length} members` : 'Start chatting...'}
                          </span>
                        )}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )
        ) : filteredUsers.length === 0 ? (
          <p className="py-10 text-center text-xs text-[var(--text-muted)]">No registered users found</p>
        ) : (
          <div className="space-y-1">
            {filteredUsers.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => onSelectUser(u.id)}
                className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition hover:bg-[var(--bg-hover)]"
              >
                <Avatar name={u.username} color={u.avatar_color} isOnline={u.is_online} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{u.username}</p>
                  <p className="truncate text-xs text-[var(--text-secondary)]">
                    {u.is_online ? 'Online • Click to chat' : u.email}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
