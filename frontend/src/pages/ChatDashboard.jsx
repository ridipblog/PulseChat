import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import Sidebar from '../components/Sidebar';
import ChatWindow from '../components/ChatWindow';
import NewGroupDialog from '../components/NewGroupDialog';

export default function ChatDashboard() {
  const { user, logout } = useAuth();
  const { socket, connected } = useSocket();

  const [conversations, setConversations] = useState([]);
  const [users, setUsers] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [typingByConv, setTypingByConv] = useState({});
  const [groupModalOpen, setGroupModalOpen] = useState(false);

  const loadConversations = useCallback(async () => {
    try {
      const data = await apiRequest('/conversations');
      setConversations(data.conversations || []);
    } catch (err) {
      console.error('Failed to load conversations:', err);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    try {
      const data = await apiRequest('/users');
      setUsers(data.users || []);
    } catch (err) {
      console.error('Failed to load users:', err);
    }
  }, []);

  useEffect(() => {
    loadConversations();
    loadUsers();
  }, [loadConversations, loadUsers]);

  // Fetch messages when active conversation changes
  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    setLoadingMessages(true);
    apiRequest(`/conversations/${activeConvId}/messages`)
      .then((data) => setMessages(data.messages || []))
      .catch((err) => console.error('Load messages error:', err))
      .finally(() => setLoadingMessages(false));

    socket?.emit('join_conversation', { conversationId: activeConvId });
  }, [activeConvId, socket]);

  // Socket.IO real-time listeners
  useEffect(() => {
    if (!socket) return;

    const handleReceiveMessage = (message) => {
      if (!message) return;
      if (message?.conversation_id === activeConvId) {
        setMessages((prev) => {
          if (prev.some((m) => m?.id === message.id)) return prev;
          return [...prev, message];
        });
      }
      loadConversations();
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
    socket.on('user_status', handleUserStatus);
    socket.on('conversation_created', handleConversationCreated);
    socket.on('user_typing', handleUserTyping);
    socket.on('user_stop_typing', handleUserStopTyping);

    return () => {
      socket.off('receive_message', handleReceiveMessage);
      socket.off('user_status', handleUserStatus);
      socket.off('conversation_created', handleConversationCreated);
      socket.off('user_typing', handleUserTyping);
      socket.off('user_stop_typing', handleUserStopTyping);
    };
  }, [socket, activeConvId, user?.id, loadConversations]);

  // Clicking a user immediately finds or creates a 1-to-1 chat and opens it
  async function handleSelectUser(targetUserId) {
    try {
      const data = await apiRequest('/conversations', {
        method: 'POST',
        body: JSON.stringify({ targetUserId }),
      });
      await loadConversations();
      if (data?.conversation?.id) {
        setActiveConvId(data.conversation.id);
      }
    } catch (err) {
      console.error('Failed to open 1-to-1 chat:', err);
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

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Sidebar (hidden on mobile when a chat is open) */}
      <div className={`${activeConvId ? 'hidden md:flex' : 'flex'} h-full w-full md:w-auto`}>
        <Sidebar
          currentUser={user}
          connected={connected}
          conversations={conversations}
          users={users}
          activeConversationId={activeConvId}
          onSelectConversation={setActiveConvId}
          onSelectUser={handleSelectUser}
          onOpenNewGroup={() => setGroupModalOpen(true)}
          onLogout={logout}
        />
      </div>

      {/* Chat Window (hidden on mobile when no chat is open) */}
      <div className={`${activeConvId ? 'flex' : 'hidden md:flex'} h-full flex-1`}>
        <ChatWindow
          conversation={activeConversation}
          currentUser={user}
          messages={messages}
          loadingMessages={loadingMessages}
          typingUsers={activeTypingUsers}
          onSendMessage={handleSendMessage}
          onTyping={(id) => socket?.emit('typing', { conversationId: id })}
          onStopTyping={(id) => socket?.emit('stop_typing', { conversationId: id })}
          onBackMobile={() => setActiveConvId(null)}
        />
      </div>

      <NewGroupDialog
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        users={users}
        onCreateGroup={handleCreateGroup}
      />
    </div>
  );
}
