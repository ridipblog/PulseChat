import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  FileText,
  Loader2,
  MessageCircle,
  Paperclip,
  Send,
  X,
} from 'lucide-react';
import Avatar from './Avatar';
import { apiRequest } from '../lib/api';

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
  messages,
  loadingMessages,
  typingUsers,
  onSendMessage,
  onTyping,
  onStopTyping,
  onBackMobile,
}) {
  const [text, setText] = useState('');
  const [pendingFile, setPendingFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const typingTimeoutRef = useRef(null);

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
        <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-indigo-500/20 to-violet-500/20 ring-1 ring-indigo-500/30">
          <MessageCircle className="h-10 w-10 text-indigo-500" />
        </div>
        <h2 className="text-xl font-bold text-[var(--text-primary)]">Select a conversation</h2>
        <p className="mt-2 max-w-sm text-sm text-[var(--text-secondary)]">
          Pick an existing chat from the sidebar, click anyone in{' '}
          <span className="font-medium text-indigo-500">People</span> to start a 1-to-1 chat, or create a new group.
        </p>
      </main>
    );
  }

  const other = !conversation?.is_group
    ? (conversation?.members ?? []).find((m) => m.id !== currentUser?.id)
    : null;
  const title = conversation?.is_group ? conversation?.name : other?.username ?? 'Direct Chat';
  const isOnline = !conversation?.is_group && Boolean(other?.is_online);

  async function handleFileSelect(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError('');
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const uploaded = await apiRequest('/upload', {
        method: 'POST',
        body: formData,
      });
      setPendingFile(uploaded);
    } catch (err) {
      setUploadError(err.message);
    } finally {
      setUploading(false);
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
      {/* Header */}
      <header className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-header)] px-4 py-3 backdrop-blur-md">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Back to conversations"
            className="rounded-xl p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] md:hidden"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <Avatar
            name={title}
            color={other?.avatar_color}
            isGroup={conversation.is_group}
            isOnline={isOnline}
          />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
            <p className="truncate text-xs text-[var(--text-secondary)]">
              {conversation?.is_group
                ? `${(conversation?.members ?? []).length} members: ${(conversation?.members ?? []).map((m) => m.username).join(', ')}`
                : isOnline
                  ? 'Active now'
                  : 'Offline'}
            </p>
          </div>
        </div>
      </header>

      {/* Messages Feed */}
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-5 sm:px-6">
        {loadingMessages ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <p className="text-sm font-medium text-[var(--text-secondary)]">No messages yet</p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">Say hello or share a file to get started!</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.sender_id === currentUser.id;
            const isImage = msg.file_type?.startsWith('image/');

            return (
              <div
                key={msg.id}
                className={`flex items-end gap-2.5 ${isMine ? 'justify-end' : 'justify-start'}`}
              >
                {!isMine && (
                  <Avatar
                    name={msg.sender_name}
                    color={msg.sender_avatar_color}
                    size="sm"
                  />
                )}

                <div
                  className={`max-w-[78%] rounded-2xl px-4 py-2.5 shadow-sm sm:max-w-md ${
                    isMine
                      ? 'rounded-br-md bg-[var(--brand-primary)] text-white'
                      : 'rounded-bl-md border border-[var(--border-subtle)] bg-[var(--bg-incoming)] text-[var(--text-primary)]'
                  }`}
                >
                  {!isMine && conversation.is_group && (
                    <p className="mb-1 text-[11px] font-semibold text-indigo-500">
                      {msg.sender_name}
                    </p>
                  )}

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
                              ? 'bg-black/20 hover:bg-black/30'
                              : 'bg-[var(--bg-file-in)] hover:opacity-90'
                          }`}
                        >
                          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${isMine ? 'bg-white/15' : 'bg-indigo-500/15 text-indigo-500'}`}>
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

                  {msg.content && (
                    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                      {msg.content}
                    </p>
                  )}

                  <p
                    className={`mt-1 text-right text-[10px] ${
                      isMine ? 'text-indigo-100/80' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {formatMessageTime(msg.created_at)}
                  </p>
                </div>
              </div>
            );
          })
        )}

        {typingUsers.length > 0 && (
          <div className="flex items-center gap-2 px-1 text-xs text-indigo-500">
            <span className="flex gap-1">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-indigo-500 [animation-delay:-0.3s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-indigo-500 [animation-delay:-0.15s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-indigo-500" />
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
      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-header)] px-4 py-3 backdrop-blur-md">
        {uploadError && (
          <div role="alert" className="mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
            {uploadError}
          </div>
        )}

        {pendingFile && (
          <div className="mb-2.5 flex items-center justify-between rounded-xl border border-indigo-500/30 bg-[var(--bg-chip)] px-3 py-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <FileText className="h-4 w-4 shrink-0 text-indigo-500" />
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

        <form onSubmit={handleSubmit} className="flex items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            onChange={handleFileSelect}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            title="Attach file"
            aria-label="Attach file"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition hover:border-indigo-500/50 hover:text-indigo-500 disabled:opacity-50"
          >
            {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Paperclip className="h-5 w-5" />}
          </button>

          <input
            type="text"
            value={text}
            onChange={handleInputChange}
            placeholder="Write a message..."
            className="h-11 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
          />

          <button
            type="submit"
            disabled={(!text.trim() && !pendingFile) || uploading}
            aria-label="Send message"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-primary)] text-white shadow-md transition hover:bg-[var(--brand-primary-hover)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </main>
  );
}
