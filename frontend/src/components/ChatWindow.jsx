import { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  FileText,
  Loader2,
  MessageCircle,
  Paperclip,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import Avatar from './Avatar';
import MessageTicks from './MessageTicks';
import { apiRequest } from '../lib/api';
import { createP2PSender } from '../lib/p2pTransfer';

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatMessageTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function ChatWindow({
  conversation,
  currentUser,
  socket,
  messages,
  loadingMessages,
  typingUsers,
  onSendMessage,
  onAddP2PMessage,
  onDeleteMessage,
  onDeleteGroup,
  onTyping,
  onStopTyping,
  onBackMobile,
}) {
  const [text, setText] = useState('');
  const [pendingFile, setPendingFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [p2pProgress, setP2pProgress] = useState(null);
  const [uploadError, setUploadError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const p2pInputRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const deleteDialogRef = useRef(null);
  const deleteTitleId = useId();

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, conversation?.id, typingUsers.length]);

  useEffect(() => {
    setText('');
    setPendingFile(null);
    setUploadError('');
  }, [conversation?.id]);

  if (!conversation) {
    return (
      <main className="hidden flex-1 flex-col items-center justify-center bg-[var(--bg-chat)] p-8 text-center md:flex">
        <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-[var(--brand-soft)]">
          <MessageCircle className="h-10 w-10 text-[var(--brand-text)]" />
        </div>
        <h2 className="text-xl font-bold text-[var(--text-primary)]">Select a conversation</h2>
        <p className="mt-2 max-w-sm text-sm text-[var(--text-secondary)]">
          Pick a chat from the <span className="font-medium text-[var(--brand-text)]">Messages</span> panel or click any person&apos;s avatar to start a 1-to-1 chat immediately.
        </p>
      </main>
    );
  }

  const members = conversation?.members ?? [];
  const other = !conversation?.is_group
    ? members.find((m) => m.id !== currentUser?.id)
    : null;
  const title = conversation?.is_group ? conversation?.name : other?.username ?? 'Direct Chat';
  const isOnline = !conversation?.is_group && Boolean(other?.is_online);
  const onlineGroupCount = conversation?.is_group
    ? members.filter((m) => m.is_online).length
    : 0;
  const currentMember = members.find((m) => m.id === currentUser?.id);
  const canDeleteGroup = Boolean(
    conversation?.is_group &&
      (conversation?.created_by === currentUser?.id || currentMember?.role === 'admin')
  );

  function handleDeleteMsg(messageId) {
    if (!conversation?.id || !onDeleteMessage) return;
    setUploadError('');
    onDeleteMessage(conversation.id, messageId);
  }

  async function handleConfirmDeleteGroup() {
    if (!conversation?.id || !onDeleteGroup) return;
    setDeleting(true);
    try {
      await onDeleteGroup(conversation.id);
      deleteDialogRef.current?.close();
    } catch (err) {
      setUploadError(err?.message ?? 'Failed to delete group');
      deleteDialogRef.current?.close();
    } finally {
      setDeleting(false);
    }
  }

  async function handleFileSelect(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError('');
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const uploaded = await apiRequest(`/upload?conversationId=${conversation.id}`, {
        method: 'POST',
        body: formData,
      });
      setPendingFile(uploaded);
    } catch (err) {
      setUploadError(err?.message ?? 'File upload failed');
    } finally {
      setUploading(false);
    }
  }

  function handleP2PFileSelect(e) {
    try {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      if (!socket || conversation?.is_group || !other?.id) {
        setUploadError('Private P2P transfer is only available in 1-to-1 chats.');
        return;
      }
      if (!isOnline) {
        setUploadError(`${other.username} must be online for Private P2P file transfer.`);
        return;
      }

      setUploadError('');
      setP2pProgress(0);
      const transferId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

      createP2PSender({
        socket,
        conversationId: conversation.id,
        targetUserId: other.id,
        file,
        transferId,
        onProgress: (pct) => setP2pProgress(pct),
        onComplete: () => {
          setP2pProgress(null);
          try {
            const objectUrl = URL.createObjectURL(file);
            onAddP2PMessage?.(conversation.id, {
              id: `p2p-${transferId}`,
              conversation_id: conversation.id,
              sender_id: currentUser?.id,
              sender_name: currentUser?.username,
              content: null,
              file_url: objectUrl,
              file_name: file.name,
              file_type: file.type,
              file_size: file.size,
              isP2P: true,
              created_at: new Date().toISOString(),
            });
          } catch (blobErr) {
            setUploadError(blobErr?.message ?? 'Failed to create local file preview');
          }
        },
        onError: (err) => {
          setP2pProgress(null);
          setUploadError(err?.message ?? 'Private P2P transfer failed');
        },
      });
    } catch (err) {
      setP2pProgress(null);
      setUploadError(err?.message ?? 'Failed to start Private P2P transfer');
    }
  }

  function handleInputChange(e) {
    setText(e.target.value);
    onTyping(conversation.id);
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      onStopTyping(conversation.id);
    }, 1500);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed && !pendingFile) return;

    setUploadError('');
    clearTimeout(typingTimeoutRef.current);
    onStopTyping(conversation.id);

    const payload = {
      conversationId: conversation.id,
      content: trimmed || null,
      ...(pendingFile ?? {}),
    };

    const previousText = text;
    const previousFile = pendingFile;
    setText('');
    setPendingFile(null);

    try {
      await onSendMessage(payload);
    } catch (err) {
      setText(previousText);
      setPendingFile(previousFile);
      setUploadError(err?.message ?? 'Failed to send message');
    }
  }

  return (
    <main className="flex h-full flex-1 flex-col bg-[var(--bg-chat)]">
      {/* Chat Header */}
      <header className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-header)] px-5 py-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Back to conversations"
            className="rounded-xl p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] md:hidden"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          {conversation?.is_group ? (
            <div className="flex items-center -space-x-2">
              <Avatar name={title} isGroup size="md" />
              {members.slice(0, 3).map((m) => (
                <div key={m.id} className="rounded-full ring-2 ring-[var(--bg-header)]">
                  <Avatar name={m.username} src={m.avatar_url} color={m.avatar_color} size="sm" />
                </div>
              ))}
            </div>
          ) : (
            <Avatar name={title} src={other?.avatar_url} color={other?.avatar_color} isOnline={isOnline} />
          )}

          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-[var(--text-primary)]">{title}</h2>
            <p className="truncate text-xs font-medium text-emerald-600 dark:text-emerald-400">
              {conversation?.is_group
                ? `+${onlineGroupCount} Online • ${members.length} members`
                : isOnline
                  ? 'Active now'
                  : 'Offline'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {canDeleteGroup && (
            <button
              type="button"
              onClick={() => deleteDialogRef.current?.showModal()}
              title="Delete Group"
              aria-label="Delete Group"
              className="rounded-xl p-2 text-[var(--text-secondary)] transition hover:bg-rose-500/15 hover:text-rose-500"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onBackMobile}
            title="Close chat (Esc)"
            aria-label="Close chat"
            className="hidden items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] md:inline-flex"
          >
            <X className="h-4 w-4" />
            <span>Esc</span>
          </button>
        </div>
      </header>

      {/* Messages Feed */}
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-7">
        {loadingMessages ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--brand-primary)]" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <p className="text-sm font-medium text-[var(--text-secondary)]">No messages yet</p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">Say hello or share a file to get started!</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.sender_id === currentUser?.id;
            const isImage = msg.file_type?.startsWith('image/');
            const canDeleteMsg = !msg.isP2P && (isMine || canDeleteGroup);

            return (
              <div
                key={msg.id}
                className={`group flex items-start gap-2.5 ${isMine ? 'justify-end' : 'justify-start'}`}
              >
                {!isMine && (
                  <Avatar
                    name={msg.sender_name}
                    src={msg.sender_avatar_url}
                    color={msg.sender_avatar_color}
                    size="sm"
                  />
                )}

                {isMine && canDeleteMsg && (
                  <button
                    type="button"
                    onClick={() => handleDeleteMsg(msg.id)}
                    title="Delete for everyone"
                    aria-label="Delete message"
                    className="mt-6 rounded-lg p-1.5 text-[var(--text-muted)] opacity-0 transition group-hover:opacity-100 hover:bg-rose-500/15 hover:text-rose-500 focus:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}

                <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} max-w-[78%] sm:max-w-md`}>
                  <span className="mb-1 px-1 text-xs font-semibold text-[var(--text-secondary)]">
                    {isMine ? currentUser?.username : msg.sender_name}
                  </span>

                  <div
                    className={`w-full rounded-2xl px-4 py-2.5 shadow-sm ${
                      isMine
                        ? 'rounded-tr-sm bg-[var(--bg-outgoing)] text-[var(--text-outgoing)]'
                        : 'rounded-tl-sm border border-[var(--border-subtle)] bg-[var(--bg-incoming)] text-[var(--text-primary)]'
                    }`}
                  >
                    {msg.file_url && (
                      <div className="mb-1.5">
                        {isImage ? (
                          <a href={msg.file_url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl">
                            <img
                              src={msg.file_url}
                              alt={msg.file_name || 'Shared image'}
                              className="max-h-64 w-full rounded-xl object-cover transition hover:opacity-95"
                            />
                          </a>
                        ) : (
                          <a
                            href={msg.file_url}
                            download={msg.file_name}
                            target="_blank"
                            rel="noreferrer"
                            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition ${
                              isMine
                                ? 'bg-black/8 hover:bg-black/12'
                                : 'bg-[var(--bg-file-in)] hover:opacity-90'
                            }`}
                          >
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand-text)]">
                              <FileText className="h-5 w-5" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-medium">{msg.file_name}</p>
                              <p className="text-[11px] opacity-75">{formatBytes(msg.file_size)}</p>
                            </div>
                            <Download className="h-4 w-4 shrink-0 opacity-80" />
                          </a>
                        )}
                      </div>
                    )}

                    {msg.isP2P && (
                      <div className="mb-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <ShieldCheck className="h-3 w-3" />
                        Private P2P • Not saved on server
                      </div>
                    )}

                    {msg.content && (
                      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                        {msg.content}
                      </p>
                    )}

                    <div className="mt-1 flex items-center justify-end gap-1 text-[10px]">
                      <span className="opacity-65">{formatMessageTime(msg.created_at)}</span>
                      {isMine && !msg.isP2P && <MessageTicks status={msg.status} />}
                    </div>
                  </div>
                </div>

                {!isMine && canDeleteMsg && (
                  <button
                    type="button"
                    onClick={() => handleDeleteMsg(msg.id)}
                    title="Delete for everyone"
                    aria-label="Delete message"
                    className="mt-6 rounded-lg p-1.5 text-[var(--text-muted)] opacity-0 transition group-hover:opacity-100 hover:bg-rose-500/15 hover:text-rose-500 focus:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}

                {isMine && (
                  <Avatar
                    name={currentUser?.username}
                    src={currentUser?.avatar_url}
                    color={currentUser?.avatar_color}
                    size="sm"
                  />
                )}
              </div>
            );
          })
        )}

        {typingUsers.length > 0 && (
          <div className="flex items-center gap-2 px-1 text-xs text-[var(--text-secondary)]">
            <span className="flex gap-1">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--brand-primary)] [animation-delay:-0.3s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--brand-primary)] [animation-delay:-0.15s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--brand-primary)]" />
            </span>
            <span>
              {typingUsers.map((u) => u.username).join(', ')}{' '}
              {typingUsers.length === 1 ? 'is' : 'are'} typing...
            </span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Composer */}
      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-header)] px-5 py-3.5">
        {uploadError && (
          <div role="alert" className="mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
            {uploadError}
          </div>
        )}

        {pendingFile && (
          <div className="mb-2.5 flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chip)] px-3 py-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <FileText className="h-4 w-4 shrink-0 text-[var(--brand-text)]" />
              <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                {pendingFile.fileName} ({formatBytes(pendingFile.fileSize)})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPendingFile(null)}
              aria-label="Remove attachment"
              className="rounded-lg p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {p2pProgress !== null && (
          <div className="mb-2.5 flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>Sending Private P2P file... {p2pProgress}%</span>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 focus-within:border-[var(--brand-primary)] focus-within:ring-2 focus-within:ring-[var(--ring-active)]"
        >
          <input
            ref={fileInputRef}
            type="file"
            onChange={handleFileSelect}
            className="hidden"
          />
          <input
            ref={p2pInputRef}
            type="file"
            onChange={handleP2PFileSelect}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            title="Attach file (saved in chat history)"
            aria-label="Attach file"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
          </button>

          {!conversation?.is_group && (
            <button
              type="button"
              onClick={() => p2pInputRef.current?.click()}
              disabled={p2pProgress !== null}
              title={
                isOnline
                  ? 'Send Private P2P File (direct browser-to-browser, never saved on server)'
                  : `${other?.username || 'User'} must be online for Private P2P`
              }
              aria-label="Send Private P2P File"
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition disabled:opacity-50 ${
                isOnline
                  ? 'text-emerald-600 hover:bg-emerald-500/15 dark:text-emerald-400'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
            </button>
          )}

          <input
            type="text"
            value={text}
            onChange={handleInputChange}
            placeholder="Type Message.."
            className="h-9 flex-1 bg-transparent px-1 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none"
          />

          <button
            type="submit"
            disabled={(!text.trim() && !pendingFile) || uploading}
            aria-label="Send message"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-primary)] text-white shadow-sm transition hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>

      {/* Delete Group Confirmation Modal */}
      <dialog
        ref={deleteDialogRef}
        closedby="any"
        aria-labelledby={deleteTitleId}
        onClose={() => {
          if (deleteDialogRef.current) deleteDialogRef.current.returnValue = '';
        }}
        className="m-auto w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] p-6 shadow-2xl"
      >
        <h1 id={deleteTitleId} className="text-base font-bold text-[var(--text-primary)]">
          Delete &ldquo;{title}&rdquo;?
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
          This will permanently delete this group chat and all its messages for every member.
        </p>
        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            autoFocus
            onClick={() => deleteDialogRef.current?.close()}
            className="rounded-xl px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={handleConfirmDeleteGroup}
            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-60"
          >
            {deleting ? 'Deleting...' : 'Delete Group'}
          </button>
        </div>
      </dialog>
    </main>
  );
}
