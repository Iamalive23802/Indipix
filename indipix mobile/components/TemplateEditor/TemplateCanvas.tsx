import React from 'react';
import { View, Text, Image, TouchableOpacity, Platform, Pressable, StyleSheet } from 'react-native';
import ViewShot from 'react-native-view-shot';
import { Image as ImageIcon, Square } from 'lucide-react-native';
import { TextElement } from './types';
import { DraggableTextElement } from './DraggableTextElement';
import { DraggableProfilePhoto } from './DraggableProfilePhoto';
import { DraggableShapeElement } from './DraggableShapeElement';
import { styles } from './styles';
import type { ContentBounds } from './utils';

/** `indipix-watermark.png` intrinsic ratio — vertical strip only. */
const WATERMARK_SRC_W = 82;
const WATERMARK_SRC_H = 334;
const WATERMARK_ASPECT = WATERMARK_SRC_W / WATERMARK_SRC_H;

interface TemplateCanvasProps {
  templateImageUrl: string | null;
  canvasWidth: number;
  canvasHeight: number;
  /** Visible template image area (`contain`; excludes letterboxing). Shapes/text/profile clamp here. */
  contentBounds: ContentBounds;
  canvasRef: React.RefObject<ViewShot | null>;
  textElements: TextElement[];
  shapeElements?: import('./types').ShapeElement[];
  selectedShapeId?: string | null;
  selectedTextId: string | null;
  editingTextId: string | null;
  profilePhoto: string | null;
  profilePhotoPosition: { x: number; y: number } | null;
  profilePhotoSize: number;
  profilePhotoShape?: import('./types').ProfilePhotoShape;
  selectedProfilePhoto: boolean;
  partyLogo: string | null;
  showLogo: boolean;
  /** When false (non–Politician / non–Brand profile), hide logo UI entirely */
  partyLogoEligible: boolean;
  onImageLoad: (event: any) => void;
  onCanvasPress: () => void;
  onTextSelect: (id: string) => void;
  onTextStartEdit: (id: string) => void;
  onTextEndEdit: () => void;
  onTextDelete: (id: string) => void;
  onTextUpdate: (id: string, updates: Partial<TextElement>) => void;
  onShapeSelect?: (id: string) => void;
  onShapeUpdate?: (id: string, updates: Partial<import('./types').ShapeElement>) => void;
  onProfilePhotoSelect: () => void;
  onProfilePhotoPositionUpdate: (x: number, y: number) => void;
  onProfilePhotoSizeUpdate: (size: number) => void;
  onProfilePhotoError: () => void;
  onPickProfilePhoto: () => void;
  onToggleLogo: () => void;
  onLogoError: () => void;
  /** Render watermark overlay (used only during export). */
  showWatermark?: boolean;
}

export function TemplateCanvas({
  templateImageUrl,
  canvasWidth,
  canvasHeight,
  contentBounds,
  canvasRef,
  textElements,
  shapeElements = [],
  selectedShapeId = null,
  selectedTextId,
  editingTextId,
  profilePhoto,
  profilePhotoPosition,
  profilePhotoSize,
  profilePhotoShape = 'circle',
  selectedProfilePhoto,
  partyLogo,
  showLogo,
  partyLogoEligible,
  onImageLoad,
  onCanvasPress,
  onTextSelect,
  onTextStartEdit,
  onTextEndEdit,
  onTextDelete,
  onTextUpdate,
  onShapeSelect,
  onShapeUpdate,
  onProfilePhotoSelect,
  onProfilePhotoPositionUpdate,
  onProfilePhotoSizeUpdate,
  onProfilePhotoError,
  onPickProfilePhoto,
  onToggleLogo,
  onLogoError,
  showWatermark = false,
}: TemplateCanvasProps) {
  const stripMaxH = canvasHeight * 0.28;
  let stripH = stripMaxH;
  let stripW = stripH * WATERMARK_ASPECT;
  const stripMaxW = Math.max(18, canvasWidth * 0.085);
  if (stripW > stripMaxW) {
    stripW = stripMaxW;
    stripH = stripW / WATERMARK_ASPECT;
  }
  const stripTop = Math.max(4, (canvasHeight - stripH) / 2);

  const canvasContent = (
    <>
      <View style={[styles.canvasBackgroundClip, { width: canvasWidth, height: canvasHeight }]}>
        {templateImageUrl ? (
          <Image
            source={{ uri: templateImageUrl }}
            style={[styles.canvasImage, { width: canvasWidth, height: canvasHeight }]}
            resizeMode="contain"
            onLoad={onImageLoad}
          />
        ) : (
          <View style={[styles.placeholderCanvas, { width: canvasWidth, height: canvasHeight }]}>
            <Text style={styles.placeholderText}>No Image</Text>
          </View>
        )}

        {/* Background press target (inside clip layer so taps still dismiss selection). */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onCanvasPress} />
      </View>

      {/* Shape Elements (behind text/profile) */}
      {shapeElements.map((shape) => (
        <DraggableShapeElement
          key={shape.id}
          shape={shape}
          isSelected={shape.id === selectedShapeId}
          onSelect={() => onShapeSelect?.(shape.id)}
          onUpdate={(updates) => onShapeUpdate?.(shape.id, updates)}
          contentBounds={contentBounds}
        />
      ))}

      {/* Text Elements */}
      {textElements.map((element) => (
          <DraggableTextElement
            key={element.id}
            element={element}
            isSelected={element.id === selectedTextId}
            isEditing={editingTextId === element.id}
            onSelect={() => onTextSelect(element.id)}
            onStartEdit={() => onTextStartEdit(element.id)}
            onEndEdit={onTextEndEdit}
            onDelete={() => onTextDelete(element.id)}
            onUpdate={(updates) => onTextUpdate(element.id, updates)}
            contentBounds={contentBounds}
          />
      ))}

      {/* Profile Photo - Draggable and Resizable */}
      {profilePhoto && profilePhotoPosition ? (
        <DraggableProfilePhoto
          photoUri={profilePhoto}
          position={profilePhotoPosition}
          size={profilePhotoSize}
          shape={profilePhotoShape}
          isSelected={selectedProfilePhoto}
          onSelect={onProfilePhotoSelect}
          onUpdatePosition={onProfilePhotoPositionUpdate}
          onUpdateSize={onProfilePhotoSizeUpdate}
          contentBounds={contentBounds}
          onError={onProfilePhotoError}
        />
      ) : (
        <TouchableOpacity 
          style={[styles.addPhotoButton, { 
            position: 'absolute',
            bottom: 24,
            right: 24,
          }]}
          onPress={onPickProfilePhoto}
        >
          <ImageIcon size={32} color="rgba(255,255,255,0.9)" />
          <Text style={styles.addPhotoText}>Add Photo</Text>
        </TouchableOpacity>
      )}

      {/* Add Logo Button — only for Politician / Brand profiles */}
      {partyLogoEligible ? (
        <TouchableOpacity 
          style={[styles.addLogoButton, !partyLogo && styles.addLogoButtonDisabled]}
          onPress={onToggleLogo}
        >
          <Square size={24} color={partyLogo ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.5)"} />
          <Text style={[styles.addLogoText, !partyLogo && styles.addLogoTextDisabled]}>
            {partyLogo ? (showLogo ? 'Hide Logo' : 'Show Logo') : 'No Logo'}
          </Text>
        </TouchableOpacity>
      ) : null}

      {/* Political Party Logo */}
      {partyLogoEligible && showLogo && partyLogo && (
        <View style={styles.logoContainer}>
          <Image
            source={{ uri: partyLogo }}
            style={styles.partyLogoImage}
            resizeMode="cover"
            onError={onLogoError}
            onLoad={() => {
              console.log('Logo image loaded successfully');
            }}
          />
        </View>
      )}

      {showWatermark ? (
        <View
          style={[
            styles.watermarkContainer,
            {
              top: stripTop,
              width: stripW,
              height: stripH,
            },
          ]}
          pointerEvents="none"
          collapsable={false}
        >
          <Image
            source={require('../../assets/images/indipix-watermark.png')}
            style={styles.watermarkImage}
            resizeMode="contain"
          />
        </View>
      ) : null}
    </>
  );

  if (Platform.OS === 'web') {
    return (
      <View
        ref={canvasRef as any}
        style={[styles.canvasOuter, { width: canvasWidth, height: canvasHeight }]}
      >
        {canvasContent}
      </View>
    );
  }

  return (
    <ViewShot
      ref={canvasRef}
      options={{ format: 'png', quality: 1.0 }}
      style={[styles.canvasOuter, { width: canvasWidth, height: canvasHeight }]}
    >
      {canvasContent}
    </ViewShot>
  );
}
