import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { FolderOpen, LogOut, Mail, UserCheck, UserPlus, Users } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { acceptP2POffer } from '../lib/p2pTransfer';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import NavRail from '../components/NavRail';
import MessagesPanel from '../components/MessagesPanel';
import ChatWindow from '../components/ChatWindow';
import NewGroupDialog from '../components/NewGroupDialog';
import ThemeToggle from '../components/ThemeToggle';

export default function ChatDashboard() {
  const { user, logout, updateUser } = useAuth();
  const { socket, connected } = useSocket();

  const [activeSection, setActiveSection] = useState('messages');
  const [conversations, setConversations] = useState([]);
  const [users, setUsers] = useState([]);
  const [requests, setRequests] = useState({ incoming: [], outgoing: [] });
  const [activeConvId, setActiveConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [p2pMessagesByConv, setP2pMessagesByConv] = useState({});
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [typingByConv, setTypingByConv] = useState({});
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [pendingDeleteMsg, setPendingDeleteMsg] = useState(null);
  const [deletingMsg, setDeletingMsg] = useState(false);
  const [deleteMsgError, setDeleteMsgError] = useState('');
  const deleteMsgDialogRef = useRef(null);
  const deleteMsgTitleId = useId();

  const loadConversations = useCallback(async () => {
    try {
      const data = await apiRequest('/conversations');
      setConversations(data?.conversations ?? []);
    } catch (err) {
      console.error('Failed to load conversations:', err);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    try {
      const data = await apiRequest('/users');
      setUsers(data?.users ?? []);
    } catch (err) {
      console.error('Failed to load users:', err);
    }
  }, []);

  const loadRequests = useCallback(async () => {
    try {
      const data = await apiRequest('/requests');
      setRequests({
        incoming: data?.incoming ?? [],
        outgoing: data?.outgoing ?? [],
      });
    } catch (err) {
      console.error('Failed to load requests:', err);
    }
  }, []);

  useEffect(() => {
    loadConversations();
    loadUsers();
    loadRequests();
  }, [loadConversations, loadUsers, loadRequests]);

  // Press Escape to return to the "Select a conversation" screen (when no modal dialog is open)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && activeConvId && !document.querySelector('dialog[open]')) {
        setActiveConvId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeConvId]);

  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    setLoadingMessages(true);
    apiRequest(`/conversations/${activeConvId}/messages`)
      .then((data) => {
        setMessages(data?.messages ?? []);
        socket?.emit('mark_read', { conversationId: activeConvId });
      })
      .catch((err) => console.error('Load messages error:', err))
      .finally(() => setLoadingMessages(false));

    socket?.emit('join_conversation', { conversationId: activeConvId });
  }, [activeConvId, socket]);

  useEffect(() => {
    if (!socket) return;

    const handleReceiveMessage = (message) => {
      if (!message) return;
      if (message?.conversation_id === activeConvId) {
        setMessages((prev) => {
          if (prev.some((m) => m?.id === message.id)) return prev;
          return [...prev, message];
        });
        if (message.sender_id !== user?.id) {
          socket?.emit('mark_read', { conversationId: activeConvId });
        }
      }
      loadConversations();
    };

    const handleMessagesDelivered = (payload) => {
      const cid = Number(payload?.conversationId);
      if (!cid) return;
      if (cid === activeConvId) {
        setMessages((prev) =>
          (prev ?? []).map((m) =>
            m.sender_id === user?.id && m.status === 'sent'
              ? { ...m, status: 'delivered' }
              : m
          )
        );
      }
      setConversations((prev) =>
        (prev ?? []).map((c) =>
          c.id === cid && c.last_message?.sender_id === user?.id && c.last_message?.status === 'sent'
            ? { ...c, last_message: { ...c.last_message, status: 'delivered' } }
            : c
        )
      );
    };

    const handleMessagesRead = (payload) => {
      const cid = Number(payload?.conversationId);
      if (!cid) return;
      if (cid === activeConvId) {
        setMessages((prev) =>
          (prev ?? []).map((m) =>
            m.sender_id === user?.id && m.status !== 'read'
              ? { ...m, status: 'read' }
              : m
          )
        );
      }
      setConversations((prev) =>
        (prev ?? []).map((c) =>
          c.id === cid && c.last_message?.sender_id === user?.id
            ? { ...c, last_message: { ...c.last_message, status: 'read' } }
            : c
        )
      );
    };

    const handleUserStatus = (payload) => {
      const userId = payload?.userId;
      const isOnline = Boolean(payload?.isOnline);
      if (!userId) return;

      setUsers((prev) =>
        (prev ?? []).map((u) => (u.id === userId ? { ...u, is_online: isOnline } : u))
      );
      setConversations((prev) =>
        (prev ?? []).map((c) => ({
          ...c,
          members: (c?.members ?? []).map((m) =>
            m.id === userId ? { ...m, is_online: isOnline } : m
          ),
        }))
      );
    };

    const handleConversationCreated = () => {
      loadConversations();
    };

    const handleConversationDeleted = (payload) => {
      const deletedId = Number(payload?.conversationId);
      if (deletedId && deletedId === activeConvId) {
        setActiveConvId(null);
        setMessages([]);
      }
      loadConversations();
    };

    const handleMessageDeleted = (payload) => {
      const cid = Number(payload?.conversationId);
      const mid = Number(payload?.messageId);
      if (!cid || !mid) return;
      if (cid === activeConvId) {
        setMessages((prev) => (prev ?? []).filter((m) => m.id !== mid));
      }
      loadConversations();
    };

    const handleRequestsChanged = () => {
      loadRequests();
      loadUsers();
      loadConversations();
    };

    const handleP2PSignal = (payload) => {
      try {
        if (payload?.signal?.type !== 'offer') return;
        acceptP2POffer({
          socket,
          fromUserId: payload.fromUserId,
          fromUsername: payload.fromUsername,
          conversationId: payload.conversationId,
          signal: payload.signal,
          onFileReceived: (p2pMsg) => {
            setP2pMessagesByConv((prev) => ({
              ...prev,
              [p2pMsg.conversation_id]: [...(prev?.[p2pMsg.conversation_id] ?? []), p2pMsg],
            }));
          },
          onError: (err) => {
            console.error('Incoming P2P error:', err);
          },
        });
      } catch (err) {
        console.error('handleP2PSignal error:', err);
      }
    };

    const handleUserAvatarUpdated = (payload) => {
      const userId = payload?.userId;
      const avatarUrl = payload?.avatarUrl;
      if (!userId || !avatarUrl) return;

      if (userId === user?.id) {
        updateUser({ avatar_url: avatarUrl });
      }
      setUsers((prev) =>
        (prev ?? []).map((u) => (u.id === userId ? { ...u, avatar_url: avatarUrl } : u))
      );
      setConversations((prev) =>
        (prev ?? []).map((c) => ({
          ...c,
          members: (c?.members ?? []).map((m) =>
            m.id === userId ? { ...m, avatar_url: avatarUrl } : m
          ),
        }))
      );
      setMessages((prev) =>
        (prev ?? []).map((m) =>
          m.sender_id === userId ? { ...m, sender_avatar_url: avatarUrl } : m
        )
      );
    };

    const handleUserTyping = (payload) => {
      const conversationId = payload?.conversationId;
      const userId = payload?.userId;
      const username = payload?.username ?? 'Someone';
      if (!conversationId || !userId || userId === user?.id) return;

      setTypingByConv((prev) => {
        const list = prev?.[conversationId] ?? [];
        if (list.some((x) => x.userId === userId)) return prev;
        return { ...prev, [conversationId]: [...list, { userId, username }] };
      });
    };

    const handleUserStopTyping = (payload) => {
      const conversationId = payload?.conversationId;
      const userId = payload?.userId;
      if (!conversationId || !userId) return;

      setTypingByConv((prev) => {
        const list = prev?.[conversationId] ?? [];
        return {
          ...prev,
          [conversationId]: list.filter((x) => x.userId !== userId),
        };
      });
    };

    socket.on('receive_message', handleReceiveMessage);
    socket.on('messages_delivered', handleMessagesDelivered);
    socket.on('messages_read', handleMessagesRead);
    socket.on('message_deleted', handleMessageDeleted);
    socket.on('request_received', handleRequestsChanged);
    socket.on('request_accepted', handleRequestsChanged);
    socket.on('request_declined', handleRequestsChanged);
    socket.on('request_cancelled', handleRequestsChanged);
    socket.on('p2p_signal', handleP2PSignal);
    socket.on('user_status', handleUserStatus);
    socket.on('conversation_created', handleConversationCreated);
    socket.on('conversation_deleted', handleConversationDeleted);
    socket.on('user_avatar_updated', handleUserAvatarUpdated);
    socket.on('user_typing', handleUserTyping);
    socket.on('user_stop_typing', handleUserStopTyping);

    return () => {
      socket.off('receive_message', handleReceiveMessage);
      socket.off('messages_delivered', handleMessagesDelivered);
      socket.off('messages_read', handleMessagesRead);
      socket.off('message_deleted', handleMessageDeleted);
      socket.off('request_received', handleRequestsChanged);
      socket.off('request_accepted', handleRequestsChanged);
      socket.off('request_declined', handleRequestsChanged);
      socket.off('request_cancelled', handleRequestsChanged);
      socket.off('p2p_signal', handleP2PSignal);
      socket.off('user_status', handleUserStatus);
      socket.off('conversation_created', handleConversationCreated);
      socket.off('conversation_deleted', handleConversationDeleted);
      socket.off('user_avatar_updated', handleUserAvatarUpdated);
      socket.off('user_typing', handleUserTyping);
      socket.off('user_stop_typing', handleUserStopTyping);
    };
  }, [socket, activeConvId, user?.id, loadConversations, loadRequests, loadUsers, updateUser]);

  async function handleSelectUser(targetUserId) {
    try {
      const data = await apiRequest('/conversations', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      });
      await loadConversations();
      if (data?.conversation?.id) {
        setActiveConvId(data.conversation.id);
        setActiveSection('messages');
      }
    } catch (err) {
      console.error('Failed to open 1-to-1 chat:', err);
    }
  }

  async function handleSendRequest(targetUserId) {
    try {
      await apiRequest('/requests', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      });
      await Promise.all([loadRequests(), loadUsers()]);
    } catch (err) {
      console.error('Send request error:', err);
      throw err;
    }
  }

  async function handleRespondRequest(requestId, action) {
    try {
      const data = await apiRequest(`/requests/${requestId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      await Promise.all([loadRequests(), loadUsers(), loadConversations()]);
      if (action === 'accept' && data?.conversationId) {
        setActiveConvId(data.conversationId);
        setActiveSection('messages');
      }
    } catch (err) {
      console.error('Respond request error:', err);
      throw err;
    }
  }

  async function handleCancelRequest(requestId) {
    try {
      await apiRequest(`/requests/${requestId}`, {
        method: 'DELETE',
      });
      await Promise.all([loadRequests(), loadUsers()]);
    } catch (err) {
      console.error('Cancel request error:', err);
      throw err;
    }
  }

  async function handleCreateGroup(name, memberIds) {
    const data = await apiRequest('/conversations', {
      method: 'POST',
      body: JSON.stringify({ isGroup: true, name, memberIds }),
    });
    await loadConversations();
    if (data?.conversation?.id) {
      setActiveConvId(data.conversation.id);
      setActiveSection('messages');
    }
  }

  async function handleDeleteGroup(conversationId) {
    try {
      await apiRequest(`/conversations/${conversationId}`, {
        method: 'DELETE',
      });
      if (activeConvId === conversationId) {
        setActiveConvId(null);
        setMessages([]);
      }
      await loadConversations();
    } catch (err) {
      console.error('Delete group error:', err);
      throw err;
    }
  }

  function requestDeleteMessage(conversationId, messageId) {
    const targetMsg = (messages ?? []).find((m) => m.id === messageId);
    setDeleteMsgError('');
    setPendingDeleteMsg({
      conversationId,
      messageId,
      isFile: Boolean(targetMsg?.file_url),
      fileName: targetMsg?.file_name ?? null,
    });
    deleteMsgDialogRef.current?.showModal();
  }

  async function confirmDeleteMessage() {
    if (!pendingDeleteMsg) return;
    const { conversationId, messageId } = pendingDeleteMsg;
    setDeletingMsg(true);
    setDeleteMsgError('');
    try {
      await apiRequest(`/conversations/${conversationId}/messages/${messageId}`, {
        method: 'DELETE',
      });
      if (activeConvId === conversationId) {
        setMessages((prev) => (prev ?? []).filter((m) => m.id !== messageId));
      }
      await loadConversations();
      deleteMsgDialogRef.current?.close();
    } catch (err) {
      console.error('Delete message error:', err);
      setDeleteMsgError(err?.message ?? 'Failed to delete message');
    } finally {
      setDeletingMsg(false);
    }
  }

  function handleSendMessage(payload) {
    return new Promise((resolve, reject) => {
      if (!socket) {
        return reject(new Error('Not connected to chat server'));
      }
      socket.emit('send_message', payload, (ack) => {
        if (ack?.error) {
          return reject(new Error(ack.error));
        }
        resolve(ack);
      });
    });
  }

  const activeConversation = (conversations ?? []).find((c) => c.id === activeConvId) ?? null;
  const activeTypingUsers = typingByConv?.[activeConvId] ?? [];
  const mergedMessages = [
    ...(messages ?? []),
    ...(p2pMessagesByConv?.[activeConvId] ?? []),
  ].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

  function handleAddP2PMessage(conversationId, p2pMsg) {
    setP2pMessagesByConv((prev) => ({
      ...prev,
      [conversationId]: [...(prev?.[conversationId] ?? []), p2pMsg],
    }));
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)] lg:flex-row">
      {/* Left Navigation Rail (Desktop) */}
      <div className="hidden h-full lg:flex">
        <NavRail
          currentUser={user}
          connected={connected}
          activeSection={activeSection}
          onSelectSection={setActiveSection}
          chatCount={conversations.length}
          requestCount={requests.incoming.length}
          onAvatarUpdated={(avatarUrl) => updateUser({ avatar_url: avatarUrl })}
          onLogout={logout}
        />
      </div>

      {/* Mobile Top Bar */}
      {!activeConvId && (
        <header className="flex items-center justify-between bg-[var(--bg-rail)] px-4 py-3 text-white lg:hidden">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-xs font-extrabold text-[#180927]">
              PC
            </div>
            <span className="text-base font-bold">Chat</span>
          </div>
          <div className="flex items-center gap-1">
            <ThemeToggle className="text-slate-200 hover:bg-white/10" />
            <button
              type="button"
              onClick={logout}
              aria-label="Sign Out"
              className="rounded-xl p-2 text-slate-300 hover:bg-rose-500/20 hover:text-rose-300"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>
      )}

      {/* Center Chat Area */}
      <div className={`${activeConvId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 overflow-hidden`}>
        <ChatWindow
          conversation={activeConversation}
          currentUser={user}
          socket={socket}
          messages={mergedMessages}
          loadingMessages={loadingMessages}
          typingUsers={activeTypingUsers}
          onSendMessage={handleSendMessage}
          onAddP2PMessage={handleAddP2PMessage}
          onDeleteMessage={requestDeleteMessage}
          onDeleteGroup={handleDeleteGroup}
          onTyping={(id) => socket?.emit('typing', { conversationId: id })}
          onStopTyping={(id) => socket?.emit('stop_typing', { conversationId: id })}
          onBackMobile={() => setActiveConvId(null)}
        />
      </div>

      {/* Right Messages / People / Groups / Files Panel */}
      <div className={`${activeConvId ? 'hidden md:flex' : 'flex'} h-full flex-1 md:flex-none overflow-hidden`}>
        <MessagesPanel
          activeSection={activeSection}
          currentUser={user}
          conversations={conversations}
          users={users}
          requests={requests}
          activeMessages={messages}
          activeConversationId={activeConvId}
          typingByConv={typingByConv}
          onSelectConversation={setActiveConvId}
          onSelectUser={handleSelectUser}
          onSendRequest={handleSendRequest}
          onRespondRequest={handleRespondRequest}
          onCancelRequest={handleCancelRequest}
          onOpenNewGroup={() => setGroupModalOpen(true)}
          onDeleteFileMessage={requestDeleteMessage}
        />
      </div>

      {/* Mobile Bottom Nav */}
      {!activeConvId && (
        <nav
          aria-label="Mobile navigation"
          className="grid grid-cols-5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 lg:hidden"
        >
          {[
            { id: 'messages', label: 'Messages', icon: Mail },
            { id: 'groups', label: 'Groups', icon: Users },
            { id: 'people', label: 'People', icon: UserCheck },
            { id: 'requests', label: 'Requests', icon: UserPlus, badge: requests.incoming.length },
            { id: 'files', label: 'Files', icon: FolderOpen },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`relative flex flex-col items-center gap-0.5 py-1 text-[11px] font-medium ${
                  active ? 'text-[var(--brand-text)]' : 'text-[var(--text-muted)]'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.badge > 0 && (
                  <span className="absolute right-3 top-0.5 h-2 w-2 rounded-full bg-rose-500" />
                )}
                {item.label}
              </button>
            );
          })}
        </nav>
      )}

      <NewGroupDialog
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        users={users}
        onCreateGroup={handleCreateGroup}
      />

      {/* Delete Message / Shared File Confirmation Modal */}
      <dialog
        ref={deleteMsgDialogRef}
        closedby="any"
        aria-labelledby={deleteMsgTitleId}
        onClose={() => {
          if (deleteMsgDialogRef.current) deleteMsgDialogRef.current.returnValue = '';
          setPendingDeleteMsg(null);
          setDeleteMsgError('');
        }}
        className="m-auto w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] p-6 shadow-2xl"
      >
        <h1 id={deleteMsgTitleId} className="text-base font-bold text-[var(--text-primary)]">
          {pendingDeleteMsg?.isFile ? 'Delete shared file?' : 'Delete this message?'}
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
          {pendingDeleteMsg?.isFile
            ? `This will permanently delete "${pendingDeleteMsg.fileName || 'this file'}" for everyone in this chat.`
            : 'This will permanently delete this message for everyone in this chat.'}
        </p>
        {deleteMsgError && (
          <div role="alert" className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
            {deleteMsgError}
          </div>
        )}
        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            autoFocus
            onClick={() => deleteMsgDialogRef.current?.close()}
            className="rounded-xl px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deletingMsg}
            onClick={confirmDeleteMessage}
            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-60"
          >
            {deletingMsg ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </dialog>
    </div>
  );
}
