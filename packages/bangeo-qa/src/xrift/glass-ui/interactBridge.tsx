import React, { createContext, useContext } from 'react';

export interface BridgeInteractableProps {
  id: string;
  onInteract: (id: string) => void;
  interactionText?: string;
  enabled?: boolean;
  children: React.ReactNode;
}

export interface BridgeTextInputProps {
  id: string;
  value?: string;
  onSubmit: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  interactionText?: string;
  disabled?: boolean;
  children: React.ReactNode;
}

export interface GlassInteractBridge {
  Interactable: React.ComponentType<BridgeInteractableProps>;
  TextInput: React.ComponentType<BridgeTextInputProps>;
}

/**
 * 非XRift環境（ローカルデモ・汎用R3Fアプリ）用のフォールバック Interactable
 */
function FallbackInteractable({
  id,
  onInteract,
  enabled = true,
  children,
}: BridgeInteractableProps) {
  return (
    <group
      onClick={(e) => {
        if (!enabled) return;
        e.stopPropagation();
        onInteract?.(id);
      }}
    >
      {children}
    </group>
  );
}

/**
 * 非XRift環境用のフォールバック TextInput（クリックで入力プロンプトを開く）
 */
function FallbackTextInput({
  value = '',
  onSubmit,
  placeholder,
  maxLength,
  disabled = false,
  children,
}: BridgeTextInputProps) {
  return (
    <group
      onClick={(e) => {
        if (disabled) return;
        e.stopPropagation();
        if (typeof window !== 'undefined' && typeof window.prompt === 'function') {
          const entered = window.prompt(placeholder || 'テキストを入力してください', value);
          if (entered !== null) {
            const trimmed = maxLength ? entered.slice(0, maxLength) : entered;
            onSubmit?.(trimmed);
          }
        }
      }}
    >
      {children}
    </group>
  );
}

const DEFAULT_BRIDGE: GlassInteractBridge = {
  Interactable: FallbackInteractable,
  TextInput: FallbackTextInput,
};

const GlassInteractBridgeContext = createContext<GlassInteractBridge>(DEFAULT_BRIDGE);

/**
 * XRift 環境では @xrift/world-components の本物の Interactable / TextInput を注入するためのプロバイダ
 */
export function GlassInteractProvider({
  bridge,
  children,
}: {
  bridge: GlassInteractBridge;
  children: React.ReactNode;
}) {
  return (
    <GlassInteractBridgeContext.Provider value={bridge}>
      {children}
    </GlassInteractBridgeContext.Provider>
  );
}

export function Interactable(props: BridgeInteractableProps) {
  const { Interactable: Impl } = useContext(GlassInteractBridgeContext);
  return <Impl {...props} />;
}

export function TextInput(props: BridgeTextInputProps) {
  const { TextInput: Impl } = useContext(GlassInteractBridgeContext);
  return <Impl {...props} />;
}
