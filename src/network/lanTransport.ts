// src/network/lanTransport.ts
import TcpSocket from 'react-native-tcp-socket';
import type Server from 'react-native-tcp-socket/lib/types/Server';
import type Socket from 'react-native-tcp-socket/lib/types/Socket';
import { MultiplayerAction, SyncedTurnSnapshot } from '@/context/MultiplayerContext';

export const DEFAULT_HOTSPOT_PORT = 45678;

export type WireMessage =
  | { type: 'ACTION'; action: MultiplayerAction }
  | { type: 'STATE_SYNC'; snapshot: SyncedTurnSnapshot };

interface TransportCallbacks {
  onPeerConnected: (connected: boolean) => void;
  onActionReceived: (action: MultiplayerAction) => void;
  onStateReceived: (snapshot: SyncedTurnSnapshot) => void;
  onError?: (err: Error) => void;
}

export class LanTransport {
  private server: Server | null = null;
  private clientSocket: Socket | null = null;
  private peerSocket: Socket | null = null;
  private readBuffer = '';
  private callbacks: TransportCallbacks;

  constructor(callbacks: TransportCallbacks) {
    this.callbacks = callbacks;
  }

  startHostServer(port: number = DEFAULT_HOTSPOT_PORT): void {
    this.close();

    if (!TcpSocket || typeof TcpSocket.createServer !== 'function') {
      this.callbacks.onError?.(
        new Error(
          'Native TCP socket module is not available in this build. Build a development/preview APK to host over hotspot.'
        )
      );
      return;
    }

    this.server = TcpSocket.createServer((socket) => {
      this.peerSocket = socket;
      this.callbacks.onPeerConnected(true);

      socket.on('data', (chunk) => {
        this.handleIncomingChunk(chunk.toString('utf8'));
      });

      socket.on('close', () => {
        this.peerSocket = null;
        this.callbacks.onPeerConnected(false);
      });

      socket.on('error', (error) => {
        this.callbacks.onError?.(error);
      });
    });

    if (!this.server || typeof this.server.listen !== 'function') {
      this.callbacks.onError?.(
        new Error(
          'TCP Server native module is null. Rebuild the Android app with native modules included.'
        )
      );
      return;
    }

    this.server.on('error', (error) => {
      this.callbacks.onError?.(error);
    });

    this.server.listen({ port, host: '0.0.0.0', reuseAddress: true });
  }

  connectToHost(hostIp: string, port: number = DEFAULT_HOTSPOT_PORT): void {
    this.close();
    
    if (!TcpSocket || typeof TcpSocket.createConnection !== 'function') {
      this.callbacks.onError?.(
        new Error(
          'Native TCP socket module is not available in this build. Build a development/preview APK to connect to a host.'
        )
      );
      return;
    }

    const socket = TcpSocket.createConnection(
      {
        host: hostIp.trim(),
        port,
        interface: 'wifi',
        connectTimeout: 8000,
      },
      () => {
        this.callbacks.onPeerConnected(true);
      }
    );

    this.clientSocket = socket;

    socket.on('data', (chunk) => {
      this.handleIncomingChunk(chunk.toString('utf8'));
    });

    socket.on('close', () => {
      this.callbacks.onPeerConnected(false);
    });

    socket.on('error', (error) => {
      this.callbacks.onError?.(error);
    });
  }

  sendMessage(message: WireMessage): void {
    const payload = `${JSON.stringify(message)}\n`;
    const target = this.peerSocket ?? this.clientSocket;
    if (target) {
      target.write(payload);
    }
  }

  private handleIncomingChunk(text: string): void {
    this.readBuffer += text;
    const lines = this.readBuffer.split('\n');
    this.readBuffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as WireMessage;
        if (parsed.type === 'ACTION') {
          this.callbacks.onActionReceived(parsed.action);
        } else if (parsed.type === 'STATE_SYNC') {
          this.callbacks.onStateReceived(parsed.snapshot);
        }
      } catch (err) {
        this.callbacks.onError?.(
          err instanceof Error ? err : new Error('Failed to parse socket message')
        );
      }
    }
  }

  close(): void {
    this.readBuffer = '';
    if (this.peerSocket) {
      this.peerSocket.destroy();
      this.peerSocket = null;
    }
    if (this.clientSocket) {
      this.clientSocket.destroy();
      this.clientSocket = null;
    }
    if (this.server) {
      this.server.close();
      this.server = null;
    }
  }
}