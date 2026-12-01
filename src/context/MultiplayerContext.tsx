// src/context/MultiplayerContext.tsx
import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { GameState, BoxNumber } from '@/types/game';
import { initializeGame } from '@/game/engine';
import { LanTransport, DEFAULT_HOTSPOT_PORT } from '@/network/lanTransport';

export type NetworkRole = 'host' | 'guest';

export type MultiplayerAction =
  | { kind: 'ROLL' }
  | { kind: 'GAIN_AMMO'; boxNumber: BoxNumber }
  | { kind: 'SHOOT'; shooterBoxNumber: BoxNumber; targetBoxNumber: BoxNumber }
  | { kind: 'RELOAD'; boxNumber: BoxNumber }
  | { kind: 'START_SHOOT'; boxNumber: BoxNumber }
  | { kind: 'BUY_VEST'; recipientBoxNumber: BoxNumber };

export interface SyncedTurnSnapshot {
  gameState: GameState;
  turnMessage: string;
  highlightedPlayerId: string | null;
  highlightedBoxes: BoxNumber[];
  pendingChoiceBoxes: BoxNumber[];
}

interface MultiplayerContextValue {
  // Offline mode toggle (true = single-device pass-and-play, false = hotspot multiplayer)
  isPlayer2Connected: boolean;
  setIsPlayer2Connected: (connected: boolean) => void;

  // Session & network state
  role: NetworkRole;
  setRole: (role: NetworkRole) => void;
  hostIp: string;
  setHostIp: (ip: string) => void;
  isPeerConnected: boolean;
  setIsPeerConnected: (connected: boolean) => void;

  // Null in offline pass-and-play mode; 'player-1' for host or 'player-2' for guest in live mode
  localDevicePlayerId: string | null;

  // Shared game state
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  resetMatch: (playerNames?: string[]) => void;

  // Connection controls
  startHosting: () => void;
  joinHost: (ip: string) => void;
  disconnectNetwork: () => void;
    
  // Transport bridge hooks (to be connected to local Wi-Fi / hotspot socket layer)
  sendActionToHost: (action: MultiplayerAction) => void;
  broadcastStateToPeer: (snapshot: SyncedTurnSnapshot) => void;
  registerActionHandler: (handler: ((action: MultiplayerAction) => void) | null) => void;
  registerStateHandler: (handler: ((snapshot: SyncedTurnSnapshot) => void) | null) => void;
  dispatchIncomingAction: (action: MultiplayerAction) => void;
  applyIncomingStateSnapshot: (snapshot: SyncedTurnSnapshot) => void;
}

const MultiplayerContext = createContext<MultiplayerContextValue | undefined>(undefined);

export function MultiplayerProvider({ children }: { children: ReactNode }) {
  // Matches your existing toggle: true = offline pass-and-play, false = waiting for 2nd device over hotspot
  const [isPlayer2Connected, setIsPlayer2Connected] = useState<boolean>(false);
  const [role, setRole] = useState<NetworkRole>('host');
  const [hostIp, setHostIp] = useState<string>('192.168.43.1');
  const [isPeerConnected, setIsPeerConnected] = useState<boolean>(false);
  const [gameState, setGameState] = useState<GameState>(() =>
    initializeGame(['Player 1', 'Player 2'])
  );

  // Refs for socket event listeners so transport callbacks always invoke the latest handlers
  const actionHandlerRef = React.useRef<((action: MultiplayerAction) => void) | null>(null);
  const stateHandlerRef = React.useRef<((snapshot: SyncedTurnSnapshot) => void) | null>(null);
  const outboundActionSenderRef = React.useRef<((action: MultiplayerAction) => void) | null>(null);
  const outboundStateSenderRef = React.useRef<((snapshot: SyncedTurnSnapshot) => void) | null>(null);
  const transportRef = React.useRef<LanTransport | null>(null);

  const ensureTransport = useCallback(() => {
    if (!transportRef.current) {
      transportRef.current = new LanTransport({
        onPeerConnected: (connected) => {
          setIsPeerConnected(connected);
        },
        onActionReceived: (action) => {
          actionHandlerRef.current?.(action);
        },
        onStateReceived: (snapshot) => {
          setGameState(snapshot.gameState);
          stateHandlerRef.current?.(snapshot);
        },
        onError: (err) => {
          console.warn('LAN Transport error:', err.message);
        },
      });
    }
    return transportRef.current;
  }, []);

  const startHosting = useCallback(() => {
    setRole('host');
    setIsPeerConnected(false);
    ensureTransport().startHostServer(DEFAULT_HOTSPOT_PORT);
  }, [ensureTransport]);

  const joinHost = useCallback(
    (ip: string) => {
      setRole('guest');
      setHostIp(ip.trim());
      setIsPeerConnected(false);
      ensureTransport().connectToHost(ip.trim(), DEFAULT_HOTSPOT_PORT);
    },
    [ensureTransport]
  );

  const disconnectNetwork = useCallback(() => {
    transportRef.current?.close();
    transportRef.current = null;
    setIsPeerConnected(false);
  }, []);
  const localDevicePlayerId: string | null = isPlayer2Connected
    ? null
    : role === 'host'
    ? 'player-1'
    : 'player-2';

  const resetMatch = useCallback((playerNames: string[] = ['Player 1', 'Player 2']) => {
    setGameState(initializeGame(playerNames));
  }, []);

  const registerActionHandler = useCallback(
    (handler: ((action: MultiplayerAction) => void) | null) => {
      actionHandlerRef.current = handler;
    },
    []
  );

  const registerStateHandler = useCallback(
    (handler: ((snapshot: SyncedTurnSnapshot) => void) | null) => {
      stateHandlerRef.current = handler;
    },
    []
  );

  const dispatchIncomingAction = useCallback((action: MultiplayerAction) => {
    actionHandlerRef.current?.(action);
  }, []);

  const applyIncomingStateSnapshot = useCallback((snapshot: SyncedTurnSnapshot) => {
    setGameState(snapshot.gameState);
    stateHandlerRef.current?.(snapshot);
  }, []);

//  const sendActionToHost = useCallback((action: MultiplayerAction) => {
//    outboundActionSenderRef.current?.(action);
//  }, []);

//  const broadcastStateToPeer = useCallback((snapshot: SyncedTurnSnapshot) => {
//    outboundStateSenderRef.current?.(snapshot);
//  }, []);
  const sendActionToHost = useCallback((action: MultiplayerAction) => {
    transportRef.current?.sendMessage({ type: 'ACTION', action });
  }, []);

  const broadcastStateToPeer = useCallback((snapshot: SyncedTurnSnapshot) => {
    transportRef.current?.sendMessage({ type: 'STATE_SYNC', snapshot });
  }, []);
    
  return (
    <MultiplayerContext.Provider
      value={{
        startHosting,
        joinHost,
        disconnectNetwork,
        isPlayer2Connected,
        setIsPlayer2Connected,
        role,
        setRole,
        hostIp,
        setHostIp,
        isPeerConnected,
        setIsPeerConnected,
        localDevicePlayerId,
        gameState,
        setGameState,
        resetMatch,
        sendActionToHost,
        broadcastStateToPeer,
        registerActionHandler,
        registerStateHandler,
        dispatchIncomingAction,
        applyIncomingStateSnapshot,
      }}
    >
      {children}
    </MultiplayerContext.Provider>
  );
}

export function useMultiplayer(): MultiplayerContextValue {
  const ctx = useContext(MultiplayerContext);
  if (!ctx) {
    throw new Error('useMultiplayer must be used within a MultiplayerProvider');
  }
  return ctx;
}