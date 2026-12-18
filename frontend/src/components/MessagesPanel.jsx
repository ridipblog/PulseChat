import { useState } from 'react';
import {
  Check,
  Clock,
  FileText,
  MessageSquare,
  Paperclip,
  Search,
  SquarePen,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import Avatar from './Avatar';
import MessageTicks from './MessageTicks';

function formatTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function MessagesPanel({
  activeSection,
  currentUser,
  conversations,
  users,
  requests,
  activeMessages,
  activeConversationId,
  typingByConv,
  onSelectConversation,
  onSelectUser,
  onSendRequest,
  onRespondRequest,
  onCancelRequest,
  onOpenNewGroup,
  onDeleteFileMessage,
}) {
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState('');
  const query = search.trim().toLowerCase();

  const acceptedUsers = (users ?? []).filter((u) => u.request_status === 'accepted');
  const incomingRequests = requests?.incoming ?? [];
  const outgoingRequests = requests?.outgoing ?? [];

  const filteredConversations = (conversations ?? []).filter((c) => {
    if (activeSection === 'groups' && !c?.is_group) return false;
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

  const sharedFiles = (activeMessages ?? []).filter((m) => Boolean(m?.file_url));
  const activeConv = (conversations ?? []).find((c) => c.id === activeConversationId);
  const currentMember = (activeConv?.members ?? []).find((m) => m.id === currentUser?.id);
  const isGroupAdmin = Boolean(
    activeConv?.is_group &&
      (activeConv?.created_by === currentUser?.id || currentMember?.role === 'admin')
  );

  const panelTitle =
    activeSection === 'groups'
      ? 'Groups'
      : activeSection === 'people'
        ? 'People'
        : activeSection === 'requests'
          ? 'Chat Requests'
          : activeSection === 'files'
            ? 'Shared Files'
            : 'Messages';

  async function runAction(key, fn) {
    setActionError('');
    setBusyId(key);
    try {
      await fn();
    } catch (err) {
      setActionError(err?.message ?? 'Action failed');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <aside className="flex h-full w-full flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-panel)] shadow-sm md:w-80 lg:w-84">
      {/* Header */}
      <div className="flex items-center justify-between px-5 pt-5 pb-3">
        <h2 className="text-lg font-bold tracking-tight text-[var(--text-primary)]">{panelTitle}</h2>
        <button
          type="button"
          onClick={onOpenNewGroup}
          title="New Group Chat"
          aria-label="New Group Chat"
          className="rounded-xl p-2 text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <SquarePen className="h-4 w-4" />
        </button>
      </div>

      {actionError && (
        <div role="alert" className="mx-5 mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
          {actionError}
        </div>
      )}

      {/* Quick Online Contacts Strip (accepted contacts only) */}
      {(activeSection === 'messages' || activeSection === 'people') && acceptedUsers.length > 0 && (
        <div className="px-5 pb-3">
          <div className="flex items-center gap-3 overflow-x-auto pb-1">
            {acceptedUsers.slice(0, 12).map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => onSelectUser(u.id)}
                title={`Chat with ${u.username}`}
                className="flex shrink-0 flex-col items-center gap-1 group"
              >
                <Avatar name={u.username} src={u.avatar_url} color={u.avatar_color} isOnline={u.is_online} size="md" />
                <span className="max-w-12 truncate text-[11px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
                  {u.username.split(' ')[0]}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search */}
      {activeSection !== 'files' && activeSection !== 'requests' && (
        <div className="px-5 pb-3">
          <div className="relative">
            <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeSection === 'people' ? 'Search people...' : 'Search or start of message'
              }
              className="w-full rounded-xl bg-[var(--bg-elevated)] py-2.5 pl-4 pr-10 text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none transition focus:ring-2 focus:ring-[var(--ring-active)]"
            />
          </div>
        </div>
      )}

      {/* Main List */}
      <div className="flex-1 overflow-y-auto px-3 pb-4">
        {activeSection === 'requests' ? (
          <div className="space-y-5 px-2">
            {/* Incoming Requests */}
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Incoming ({incomingRequests.length})
              </p>
              {incomingRequests.length === 0 ? (
                <p className="rounded-xl bg-[var(--bg-elevated)] px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                  No incoming chat requests
                </p>
              ) : (
                <div className="space-y-2">
                  {incomingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar name={req.username} src={req.avatar_url} color={req.avatar_color} isOnline={req.is_online} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{req.username}</p>
                          <p className="truncate text-[11px] text-[var(--text-muted)]">{req.email}</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === `accept-${req.id}`}
                          onClick={() => runAction(`accept-${req.id}`, () => onRespondRequest(req.id, 'accept'))}
                          title="Accept request"
                          aria-label="Accept request"
                          className="rounded-lg bg-emerald-600 p-1.5 text-white transition hover:bg-emerald-500 disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `decline-${req.id}`}
                          onClick={() => runAction(`decline-${req.id}`, () => onRespondRequest(req.id, 'decline'))}
                          title="Decline request"
                          aria-label="Decline request"
                          className="rounded-lg bg-rose-500/15 p-1.5 text-rose-500 transition hover:bg-rose-500/25 disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Outgoing Sent Requests */}
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Sent ({outgoingRequests.length})
              </p>
              {outgoingRequests.length === 0 ? (
                <p className="rounded-xl bg-[var(--bg-elevated)] px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                  No pending sent requests
                </p>
              ) : (
                <div className="space-y-2">
                  {outgoingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar name={req.username} src={req.avatar_url} color={req.avatar_color} isOnline={req.is_online} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[var(--text-primary)]">{req.username}</p>
                          <p className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                            <Clock className="h-3 w-3" /> Pending
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === `cancel-${req.id}`}
                        onClick={() => runAction(`cancel-${req.id}`, () => onCancelRequest(req.id))}
                        className="shrink-0 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-rose-500/15 hover:text-rose-500 disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : activeSection === 'files' ? (
          sharedFiles.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
              <FileText className="mb-2 h-8 w-8 text-[var(--text-muted)]" />
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                {activeConversationId
                  ? 'No files shared in this chat yet.'
                  : 'Select a chat to view its shared files.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2 px-2">
              {sharedFiles.map((fileMsg) => {
                const canDeleteFile = fileMsg.sender_id === currentUser?.id || isGroupAdmin;
                return (
                  <div
                    key={fileMsg.id}
                    className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 transition hover:bg-[var(--bg-hover)]"
                  >
                    <a
                      href={fileMsg.file_url}
                      download={fileMsg.file_name}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-w-0 flex-1 items-center gap-3"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand-text)]">
                        <FileText className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {fileMsg.file_name}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {formatBytes(fileMsg.file_size)} • {fileMsg.sender_name}
                        </p>
                      </div>
                    </a>
                    {canDeleteFile && (
                      <button
                        type="button"
                        onClick={() => onDeleteFileMessage?.(activeConversationId, fileMsg.id)}
                        title="Delete file for everyone"
                        aria-label="Delete shared file"
                        className="shrink-0 rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-rose-500/15 hover:text-rose-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : activeSection === 'people' ? (
          filteredUsers.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--text-muted)]">No registered users found</p>
          ) : (
            <div className="space-y-1.5 px-1">
              {filteredUsers.map((u) => {
                const status = u.request_status ?? 'none';
                return (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5 transition hover:bg-[var(--bg-hover)]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={u.username} src={u.avatar_url} color={u.avatar_color} isOnline={u.is_online} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{u.username}</p>
                        <p className="truncate text-xs text-[var(--text-secondary)]">{u.email}</p>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {status === 'accepted' ? (
                        <button
                          type="button"
                          onClick={() => onSelectUser(u.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-hover)]"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          Chat
                        </button>
                      ) : status === 'pending_sent' ? (
                        <button
                          type="button"
                          disabled={busyId === `cancel-${u.request_id}`}
                          onClick={() => runAction(`cancel-${u.request_id}`, () => onCancelRequest(u.request_id))}
                          className="rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-rose-500/15 hover:text-rose-500 disabled:opacity-50"
                        >
                          Requested
                        </button>
                      ) : status === 'pending_received' ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyId === `accept-${u.request_id}`}
                            onClick={() => runAction(`accept-${u.request_id}`, () => onRespondRequest(u.request_id, 'accept'))}
                            title="Accept"
                            className="rounded-lg bg-emerald-600 p-1.5 text-white hover:bg-emerald-500 disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === `decline-${u.request_id}`}
                            onClick={() => runAction(`decline-${u.request_id}`, () => onRespondRequest(u.request_id, 'decline'))}
                            title="Decline"
                            className="rounded-lg bg-rose-500/15 p-1.5 text-rose-500 hover:bg-rose-500/25 disabled:opacity-50"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : status === 'declined_by_them' ? (
                        <span className="rounded-xl bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] text-[var(--text-muted)]">
                          Declined
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === `send-${u.id}`}
                          onClick={() => runAction(`send-${u.id}`, () => onSendRequest(u.id))}
                          className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-text)] disabled:opacity-50"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          Request
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : filteredConversations.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
            <Users className="mb-2 h-7 w-7 text-[var(--text-muted)]" />
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              {activeSection === 'groups' ? 'No group chats yet' : 'No conversations yet'}
            </p>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Send a request in People or create a new group.
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {activeSection === 'groups' ? 'Group Chats' : 'All Chats'}
            </p>
            {filteredConversations.map((conv) => {
              const other = !conv?.is_group
                ? (conv?.members ?? []).find((m) => m.id !== currentUser?.id)
                : null;
              const displayName = conv?.is_group ? conv?.name : other?.username ?? 'Direct Chat';
              const isOnline = !conv?.is_group && Boolean(other?.is_online);
              const isActive = conv?.id === activeConversationId;
              const lastMsg = conv?.last_message;
              const typingList = typingByConv?.[conv.id] ?? [];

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
                    src={other?.avatar_url}
                    color={other?.avatar_color}
                    isGroup={conv.is_group}
                    isOnline={isOnline}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{displayName}</p>
                      {lastMsg && (
                        <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                          {formatTime(lastMsg.created_at)}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <p className="flex min-w-0 items-center gap-1 truncate text-xs text-[var(--text-secondary)]">
                        {typingList.length > 0 ? (
                          <span className="font-medium text-emerald-600 dark:text-emerald-400">
                            {typingList[0].username} is typing...
                          </span>
                        ) : lastMsg ? (
                          <>
                            {conv.is_group && (
                              <span className="font-medium text-[var(--text-primary)]">{lastMsg.sender_name}:</span>
                            )}
                            {lastMsg.file_url && !lastMsg.content ? (
                              <span className="inline-flex items-center gap-1 text-[var(--brand-text)]">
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
                      {lastMsg && lastMsg.sender_id === currentUser?.id && typingList.length === 0 && (
                        <span className="shrink-0">
                          <MessageTicks status={lastMsg.status} />
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
