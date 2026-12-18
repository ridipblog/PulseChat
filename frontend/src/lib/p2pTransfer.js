const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

const CHUNK_SIZE = 16384; // 16 KB safe WebRTC DataChannel chunk

/**
 * Initiates a WebRTC DataChannel and streams a file directly to targetUserId's browser.
 * Zero file bytes ever touch the server.
 */
export function createP2PSender({
  socket,
  conversationId,
  targetUserId,
  file,
  transferId,
  onProgress,
  onComplete,
  onError,
}) {
  let pc;
  let channel;
  let cleanedUp = false;
  let cancelled = false;
  let timeoutId = null;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (timeoutId) clearTimeout(timeoutId);
    try {
      socket?.off?.('p2p_signal', handleSignal);
    } catch {}
    try {
      channel?.close?.();
    } catch {}
    try {
      pc?.close?.();
    } catch {}
  };

  const handleSignal = async (payload) => {
    try {
      if (
        payload?.fromUserId !== targetUserId ||
        payload?.conversationId !== conversationId ||
        payload?.signal?.transferId !== transferId
      ) {
        return;
      }

      const { type, sdp, candidate } = payload.signal ?? {};
      if (type === 'answer' && sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      } else if (type === 'candidate' && candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      }
    } catch (err) {
      cleanup();
      onError?.(err);
    }
  };

  try {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('WebRTC is not supported in this browser.');
    }

    pc = new RTCPeerConnection(ICE_CONFIG);
    channel = pc.createDataChannel('p2p-file', { ordered: true });
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = 65536;

    timeoutId = setTimeout(() => {
      if (!cleanedUp && channel.readyState !== 'open') {
        cleanup();
        onError?.(new Error('P2P connection timed out. The peer may be behind a strict firewall.'));
      }
    }, 20000);

    socket.on('p2p_signal', handleSignal);

    pc.onicecandidate = (e) => {
      try {
        if (e.candidate) {
          socket.emit('p2p_signal', {
            targetUserId,
            conversationId,
            signal: { transferId, type: 'candidate', candidate: e.candidate },
          });
        }
      } catch (err) {
        console.error('ICE candidate emit error:', err);
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        if (!cleanedUp) {
          cleanup();
          onError?.(new Error('P2P connection failed or peer disconnected.'));
        }
      }
    };

    channel.onopen = async () => {
      if (timeoutId) clearTimeout(timeoutId);
      try {
        channel.send(
          JSON.stringify({
            kind: 'meta',
            name: file.name,
            type: file.type || 'application/octet-stream',
            size: file.size,
          })
        );

        let offset = 0;
        while (offset < file.size && !cancelled) {
          if (channel.bufferedAmount > 262144) {
            await new Promise((resolve) => {
              channel.onbufferedamountlow = () => {
                channel.onbufferedamountlow = null;
                resolve();
              };
            });
          }

          const slice = file.slice(offset, offset + CHUNK_SIZE);
          const buf = await slice.arrayBuffer();
          channel.send(buf);
          offset += buf.byteLength;
          onProgress?.(Math.min(100, Math.round((offset / Math.max(file.size, 1)) * 100)));
        }

        if (!cancelled) {
          channel.send(JSON.stringify({ kind: 'eof' }));
          onComplete?.();
        }
      } catch (err) {
        onError?.(err);
      } finally {
        setTimeout(cleanup, 1000);
      }
    };

    channel.onerror = () => {
      cleanup();
      onError?.(new Error('P2P data channel error.'));
    };

    (async () => {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit(
          'p2p_signal',
          {
            targetUserId,
            conversationId,
            signal: { transferId, type: 'offer', sdp: pc.localDescription },
          },
          (ack) => {
            if (ack?.error) {
              cleanup();
              onError?.(new Error(ack.error));
            }
          }
        );
      } catch (err) {
        cleanup();
        onError?.(err);
      }
    })();
  } catch (err) {
    cleanup();
    onError?.(err);
  }

  return () => {
    cancelled = true;
    cleanup();
  };
}

/**
 * Handles an incoming WebRTC P2P file offer and assembles the received Blob in-memory.
 */
export function acceptP2POffer({
  socket,
  fromUserId,
  fromUsername,
  conversationId,
  signal,
  onFileReceived,
  onError,
}) {
  const { transferId, sdp } = signal ?? {};
  let pc;
  let cleanedUp = false;
  let timeoutId = null;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (timeoutId) clearTimeout(timeoutId);
    try {
      socket?.off?.('p2p_signal', handleSignal);
    } catch {}
    try {
      pc?.close?.();
    } catch {}
  };

  const handleSignal = async (payload) => {
    try {
      if (
        payload?.fromUserId !== fromUserId ||
        payload?.conversationId !== conversationId ||
        payload?.signal?.transferId !== transferId
      ) {
        return;
      }
      if (payload.signal.type === 'candidate' && payload.signal.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(payload.signal.candidate));
      }
    } catch (err) {
      cleanup();
      onError?.(err);
    }
  };

  try {
    if (typeof RTCPeerConnection === 'undefined' || !transferId || !sdp) {
      throw new Error('Invalid or unsupported incoming P2P offer.');
    }

    pc = new RTCPeerConnection(ICE_CONFIG);

    timeoutId = setTimeout(() => {
      if (!cleanedUp) {
        cleanup();
        onError?.(new Error('Incoming P2P transfer timed out.'));
      }
    }, 30000);

    socket.on('p2p_signal', handleSignal);

    pc.onicecandidate = (e) => {
      try {
        if (e.candidate) {
          socket.emit('p2p_signal', {
            targetUserId: fromUserId,
            conversationId,
            signal: { transferId, type: 'candidate', candidate: e.candidate },
          });
        }
      } catch (err) {
        console.error('Receiver ICE candidate emit error:', err);
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        cleanup();
      }
    };

    pc.ondatachannel = (event) => {
      const channel = event.channel;
      channel.binaryType = 'arraybuffer';

      let meta = null;
      const chunks = [];

      channel.onmessage = (msgEvent) => {
        try {
          if (typeof msgEvent.data === 'string') {
            const parsed = JSON.parse(msgEvent.data);
            if (parsed?.kind === 'meta') {
              meta = parsed;
            } else if (parsed?.kind === 'eof' && meta) {
              if (timeoutId) clearTimeout(timeoutId);
              const blob = new Blob(chunks, { type: meta.type });
              const objectUrl = URL.createObjectURL(blob);
              onFileReceived?.({
                id: `p2p-${transferId}`,
                conversation_id: conversationId,
                sender_id: fromUserId,
                sender_name: fromUsername ?? 'User',
                content: null,
                file_url: objectUrl,
                file_name: meta.name,
                file_type: meta.type,
                file_size: meta.size,
                isP2P: true,
                created_at: new Date().toISOString(),
              });
              setTimeout(cleanup, 500);
            }
          } else if (msgEvent.data instanceof ArrayBuffer) {
            chunks.push(msgEvent.data);
          }
        } catch (err) {
          cleanup();
          onError?.(err);
        }
      };

      channel.onerror = () => {
        cleanup();
        onError?.(new Error('Failed to receive private P2P file.'));
      };
    };

    (async () => {
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('p2p_signal', {
          targetUserId: fromUserId,
          conversationId,
          signal: { transferId, type: 'answer', sdp: pc.localDescription },
        });
      } catch (err) {
        cleanup();
        onError?.(err);
      }
    })();
  } catch (err) {
    cleanup();
    onError?.(err);
  }
}
