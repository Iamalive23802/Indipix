import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Dimensions,
  ScrollView as RNScrollView,
  Alert,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { ScrollView as GHScrollView } from 'react-native-gesture-handler';

/** Native: RNGH ScrollView so canvas PanResponders (shape resize/move) aren't stolen by the parent scroll. */
const EditorScrollView = Platform.OS === 'web' ? RNScrollView : GHScrollView;
import { scrollInputIntoViewFromFocusEvent, type TextInputFocusEventLike } from '@/lib/scrollInputIntoView';
import { X, Undo2, Redo2, Download, Type, Image as ImageIcon, Square, Smile } from 'lucide-react-native';
import ViewShot from 'react-native-view-shot';
import { useFirebaseAuth } from '@/context/FirebaseAuthContext';
import { TemplateEditorProps } from './TemplateEditor/types';
import { getFileUrl, parseAspectRatio } from './TemplateEditor/utils';
import { useTemplateEditor } from './TemplateEditor/useTemplateEditor';
import { TemplateCanvas } from './TemplateEditor/TemplateCanvas';
import { TextPropertiesPanel } from './TemplateEditor/TextPropertiesPanel';
import { ActionButton } from './TemplateEditor/ActionButton';
import { TEMPLATE_FONT_OPTIONS, useTemplateEditorFonts } from './TemplateEditor/templateEditorFonts';
import { styles } from './TemplateEditor/styles';

const { width } = Dimensions.get('window');

/** Match Home header accent / primary (see TemplateEditor/styles.ts). */
const APP_HEADER_ACCENT = '#EAB308';
const APP_HEADER_PRIMARY = '#8B1A3D';

export function TemplateEditor({ template, onBack, onSave, continueEditing = false }: TemplateEditorProps) {
  const { state } = useFirebaseAuth();
  const [imageDimensions, setImageDimensions] = useState<{ width: number; height: number } | null>(null);
  const canvasRef = useRef<ViewShot | null>(null);
  const editorScrollRef = useRef<RNScrollView>(null);
  const onEditorFieldFocus = (e: TextInputFocusEventLike) => {
    scrollInputIntoViewFromFocusEvent(editorScrollRef, e, 140);
  };
  const [showShapePanel, setShowShapePanel] = useState(false);
  const [shapeVariant, setShapeVariant] = useState<'rectangle' | 'square' | 'circle' | 'line'>('rectangle');

  // Calculate canvas dimensions
  const canvasWidth = width - 32;
  const aspectRatio = imageDimensions 
    ? imageDimensions.height / imageDimensions.width 
    : parseAspectRatio(template.aspect_ratio || '4:5');
  const canvasHeight = canvasWidth * aspectRatio;

  // Get template image URL
  const templateImageUrl = template.file_url ? getFileUrl(template.file_url) : null;

  // Use custom hook for editor logic
  const {
    textElements,
    selectedTextId,
    editingTextId,
    showTextProperties,
    activeProperty,
    historyIndex,
    historyLength,
    partyLogo,
    showLogo,
    partyLogoEligible,
    profilePhoto,
    profilePhotoSize,
    profilePhotoPosition,
    profilePhotoShape,
    shapeElements,
    selectedShapeId,
    selectedProfilePhoto,
    isDownloading,
    exportWatermarkVisible,
    setSelectedTextId,
    setEditingTextId,
    setShowTextProperties,
    setActiveProperty,
    setShowLogo,
    setProfilePhotoPosition,
    setProfilePhotoSize,
    setProfilePhotoShape,
    setSelectedProfilePhoto,
    setSelectedShapeId,
    handleDownload,
    handleUndo,
    handleRedo,
    handleAddText,
    handleDeleteText,
    updateTextElement,
    handleAddShape,
    updateShapeElement,
    deleteShapeElement,
    moveShapeLayer,
    pickProfilePhoto,
    handleProfilePhotoError,
    contentBounds,
  } = useTemplateEditor({
    template,
    continueEditing,
    canvasWidth,
    canvasHeight,
    imageDimensions,
    canvasRef,
  });
  
  // Handle image load to get actual dimensions
  const handleImageLoad = (event: any) => {
    if (event?.nativeEvent?.source) {
      const { width: imgWidth, height: imgHeight } = event.nativeEvent.source;
      if (imgWidth && imgHeight) {
        setImageDimensions({ width: imgWidth, height: imgHeight });
      }
    }
  };

  const selectedText = textElements.find(el => el.id === selectedTextId);

  useTemplateEditorFonts();

  const colors = ['#FFFFFF', '#000000', '#881337', '#fbbf24', '#EF4444', '#10B981', '#3B82F6', '#8B5CF6'];
  const selectedShape = selectedShapeId ? shapeElements.find((s) => s.id === selectedShapeId) : null;
  const [shapeHex, setShapeHex] = useState('#FFFFFF');

  // Keep hex input in sync when switching selection
  useEffect(() => {
    if (selectedShape?.fill) setShapeHex(selectedShape.fill);
  }, [selectedShape?.id, selectedShape?.fill]);

  const handleCanvasPress = () => {
    setEditingTextId(null);
    setSelectedTextId(null);
    setShowTextProperties(false);
    setActiveProperty(null);
    setSelectedProfilePhoto(false);
    setSelectedShapeId(null);
    setShowShapePanel(false);
  };

  const handleTextSelect = (id: string) => {
    setSelectedTextId(id);
    setShowTextProperties(true);
  };

  const handleTextStartEdit = (id: string) => {
    setEditingTextId(id);
    setSelectedTextId(id);
    setShowTextProperties(true);
  };

  const handleTextEndEdit = () => {
    setEditingTextId(null);
  };

  const handleProfilePhotoSelect = () => {
    setSelectedProfilePhoto(true);
    setSelectedTextId(null);
    setShowTextProperties(false);
    setSelectedShapeId(null);
  };

  const handleShapeSelect = (id: string) => {
    setSelectedShapeId(id);
    setShowShapePanel(true);
    setSelectedTextId(null);
    setEditingTextId(null);
    setShowTextProperties(false);
    setActiveProperty(null);
    setSelectedProfilePhoto(false);
  };

  const handleProfilePhotoPositionUpdate = (x: number, y: number) => {
    setProfilePhotoPosition({ x, y });
  };

  const handleProfilePhotoSizeUpdate = (size: number) => {
    setProfilePhotoSize(size);
    if (profilePhotoPosition) {
      const newX = Math.max(0, Math.min(profilePhotoPosition.x, canvasWidth - size));
      const newY = Math.max(0, Math.min(profilePhotoPosition.y, canvasHeight - size));
      if (newX !== profilePhotoPosition.x || newY !== profilePhotoPosition.y) {
        setProfilePhotoPosition({ x: newX, y: newY });
      }
    }
  };


  const handleToggleLogo = () => {
    if (!partyLogoEligible) return;
    if (partyLogo) {
      setShowLogo(!showLogo);
      console.log('Logo button clicked. Show logo:', !showLogo);
    } else {
      console.log('No party logo available. Party:', state.user?.political_party);
    }
  };

  const handleLogoError = () => {
    setShowLogo(false);
  };

  const comingSoon = (feature: string) => {
    Alert.alert('Coming soon', `${feature} will be available in a future update.`);
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.headerButton}>
          <X size={24} color={APP_HEADER_ACCENT} />
        </TouchableOpacity>

        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={handleUndo}
            disabled={historyIndex === 0}
            style={[styles.headerButton, historyIndex === 0 && styles.headerButtonDisabled]}
          >
            <Undo2 size={20} color={historyIndex === 0 ? 'rgba(255,255,255,0.35)' : APP_HEADER_ACCENT} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleRedo}
            disabled={historyIndex === historyLength - 1}
            style={[styles.headerButton, historyIndex === historyLength - 1 && styles.headerButtonDisabled]}
          >
            <Redo2
              size={20}
              color={historyIndex === historyLength - 1 ? 'rgba(255,255,255,0.35)' : APP_HEADER_ACCENT}
            />
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          onPress={handleDownload}
          style={[styles.saveButton, isDownloading && styles.saveButtonDisabled]}
          disabled={isDownloading}
        >
          <Text style={styles.saveButtonText}>{isDownloading ? 'Downloading...' : 'Download'}</Text>
          <Download size={18} color={APP_HEADER_PRIMARY} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
      >
        <EditorScrollView
          ref={editorScrollRef}
          style={styles.canvasContainer}
          contentContainerStyle={[styles.canvasContent, { flexGrow: 1, paddingBottom: 32 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          keyboardDismissMode="on-drag"
          nestedScrollEnabled={Platform.OS === 'android'}
        >
          <View style={styles.canvasTouchable}>
            <TemplateCanvas
              templateImageUrl={templateImageUrl}
              canvasWidth={canvasWidth}
              canvasHeight={canvasHeight}
              contentBounds={contentBounds}
              canvasRef={canvasRef}
              textElements={textElements}
              shapeElements={shapeElements}
              selectedShapeId={selectedShapeId}
              selectedTextId={selectedTextId}
              editingTextId={editingTextId}
              profilePhoto={profilePhoto}
              profilePhotoPosition={profilePhotoPosition}
              profilePhotoSize={profilePhotoSize}
              profilePhotoShape={profilePhotoShape}
              selectedProfilePhoto={selectedProfilePhoto}
              partyLogo={partyLogo}
              showLogo={showLogo}
              partyLogoEligible={partyLogoEligible}
              onImageLoad={handleImageLoad}
              onCanvasPress={handleCanvasPress}
              onTextSelect={handleTextSelect}
              onTextStartEdit={handleTextStartEdit}
              onTextEndEdit={handleTextEndEdit}
              onTextDelete={handleDeleteText}
              onTextUpdate={updateTextElement}
              onShapeSelect={handleShapeSelect}
              onShapeUpdate={(id, updates) => updateShapeElement(id, updates)}
              onProfilePhotoSelect={handleProfilePhotoSelect}
              onProfilePhotoPositionUpdate={handleProfilePhotoPositionUpdate}
              onProfilePhotoSizeUpdate={handleProfilePhotoSizeUpdate}
              onProfilePhotoError={handleProfilePhotoError}
              onPickProfilePhoto={pickProfilePhoto}
              onToggleLogo={handleToggleLogo}
              onLogoError={handleLogoError}
              showWatermark={exportWatermarkVisible}
            />
          </View>

          {selectedProfilePhoto && profilePhoto && (
            <View style={styles.propertiesPanel}>
              <View style={styles.propertiesHeader}>
                <View style={styles.propertiesTitle}>
                  <ImageIcon size={14} color="#6B7280" />
                  <Text style={styles.propertiesTitleText}>Profile Photo</Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    setSelectedProfilePhoto(false);
                  }}
                >
                  <Text style={styles.doneButton}>Done</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.propertyOptionsPanel}>
                <Text style={styles.sizeLabel}>Size: {Math.round(profilePhotoSize)}px</Text>
                <Text style={styles.helpText}>Pinch with two fingers to resize, or drag to move</Text>

                <View style={styles.shapeRow}>
                  <TouchableOpacity
                    style={[styles.shapeChip, profilePhotoShape === 'circle' && styles.shapeChipActive]}
                    onPress={() => setProfilePhotoShape('circle')}
                  >
                    <Text style={[styles.shapeChipText, profilePhotoShape === 'circle' && styles.shapeChipTextActive]}>
                      Circle
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.shapeChip, profilePhotoShape === 'rounded' && styles.shapeChipActive]}
                    onPress={() => setProfilePhotoShape('rounded')}
                  >
                    <Text style={[styles.shapeChipText, profilePhotoShape === 'rounded' && styles.shapeChipTextActive]}>
                      Rounded
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.shapeChip, profilePhotoShape === 'square' && styles.shapeChipActive]}
                    onPress={() => setProfilePhotoShape('square')}
                  >
                    <Text style={[styles.shapeChipText, profilePhotoShape === 'square' && styles.shapeChipTextActive]}>
                      Square
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}

          {showShapePanel || selectedShapeId ? (
            <View style={styles.propertiesPanel}>
              <View style={styles.propertiesHeader}>
                <View style={styles.propertiesTitle}>
                  <Square size={14} color="#6B7280" />
                  <Text style={styles.propertiesTitleText}>Shape</Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                  {selectedShapeId ? (
                    <TouchableOpacity
                      onPress={() => {
                        deleteShapeElement(selectedShapeId);
                      }}
                    >
                      <Text style={styles.deletePill}>Delete</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    onPress={() => {
                      setSelectedShapeId(null);
                      setShowShapePanel(false);
                    }}
                  >
                    <Text style={styles.doneButton}>Done</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.propertyOptionsPanel}>
                <Text style={styles.helpText}>
                  {selectedShapeId
                    ? 'Drag the shape to move; drag the yellow corner (or line end) dots to resize.'
                    : 'Pick a shape, then tap Add.'}
                </Text>

                <Text style={styles.sizeLabel}>Add shape</Text>
                <View style={styles.shapeRow}>
                  {[
                    { id: 'rectangle' as const, label: 'Rectangle' },
                    { id: 'square' as const, label: 'Square' },
                    { id: 'circle' as const, label: 'Circle' },
                    { id: 'line' as const, label: 'Line' },
                  ].map((v) => (
                    <TouchableOpacity
                      key={v.id}
                      style={[styles.shapeChip, shapeVariant === v.id && styles.shapeChipActive]}
                      onPress={() => setShapeVariant(v.id)}
                    >
                      <Text style={[styles.shapeChipText, shapeVariant === v.id && styles.shapeChipTextActive]}>
                        {v.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <TouchableOpacity
                  style={[styles.translateToggle, { marginTop: 12 }]}
                  onPress={() => {
                    handleAddShape(shapeVariant);
                    setShowShapePanel(true);
                  }}
                >
                  <Text style={styles.translateToggleText}>Add</Text>
                </TouchableOpacity>

                {selectedShapeId ? (
                  <View style={styles.layerRow}>
                    <TouchableOpacity
                      style={styles.layerBtn}
                      onPress={() => moveShapeLayer(selectedShapeId, 'backward')}
                    >
                      <Text style={styles.layerBtnText}>Send back</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.layerBtn}
                      onPress={() => moveShapeLayer(selectedShapeId, 'forward')}
                    >
                      <Text style={styles.layerBtnText}>Bring front</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                <Text style={styles.sizeLabel}>Color</Text>
                <View style={styles.colorRow}>
                  {colors.map((c) => (
                    <TouchableOpacity
                      key={c}
                      style={[styles.colorSwatch, { backgroundColor: c }]}
                      onPress={() => {
                        if (selectedShapeId) updateShapeElement(selectedShapeId, { fill: c });
                        setShapeHex(c);
                      }}
                    />
                  ))}
                </View>
                <View style={styles.hexRow}>
                  <TextInput
                    value={shapeHex}
                    onChangeText={setShapeHex}
                    placeholder="#RRGGBB"
                    autoCapitalize="characters"
                    style={styles.hexInput}
                    onFocus={onEditorFieldFocus}
                  />
                  <TouchableOpacity
                    style={styles.hexApplyBtn}
                    onPress={() => {
                      const raw = shapeHex.trim();
                      const normalized = raw.startsWith('#') ? raw : `#${raw}`;
                      if (/^#[0-9A-Fa-f]{6}$/.test(normalized)) {
                        if (selectedShapeId) updateShapeElement(selectedShapeId, { fill: normalized.toUpperCase() });
                        setShapeHex(normalized.toUpperCase());
                      } else {
                        Alert.alert('Invalid color', 'Please enter a valid hex color like #FF3366');
                      }
                    }}
                  >
                    <Text style={styles.hexApplyText}>Apply</Text>
                  </TouchableOpacity>
                </View>

                {selectedShapeId && selectedShape ? (
                  <Text style={styles.helpText}>
                    Tap the shape to select, drag the body to move. Drag the yellow dots at corners (or ends for a line) to resize.
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}
        </EditorScrollView>

        {showTextProperties && selectedText ? (
          <TextPropertiesPanel
            selectedText={selectedText}
            activeProperty={activeProperty}
            fontOptions={TEMPLATE_FONT_OPTIONS}
            colors={colors}
            onClose={() => {
              setShowTextProperties(false);
              setActiveProperty(null);
              setEditingTextId(null);
              if (selectedTextId) {
                setSelectedTextId(null);
              }
            }}
            onDeleteText={handleDeleteText}
            onSetActiveProperty={setActiveProperty}
            onUpdateTextElement={updateTextElement}
            onSetEditingTextId={setEditingTextId}
          />
        ) : null}

        {/* Bottom Actions */}
        <View style={styles.bottomActions}>
          <ActionButton
            icon={<Type size={26} color="#881337" />}
            label="Add Text"
            active
            onPress={handleAddText}
          />
          <ActionButton
            icon={<ImageIcon size={26} color="#6B7280" />}
            label="Add Image"
            disabled
            onPress={() => comingSoon('Add Image')}
          />
          <ActionButton
            icon={<Square size={26} color="#6B7280" />}
            label="Shapes"
            onPress={() => {
              setShowShapePanel(true);
              setSelectedTextId(null);
              setEditingTextId(null);
              setShowTextProperties(false);
              setActiveProperty(null);
              setSelectedProfilePhoto(false);
              setSelectedShapeId(null);
            }}
          />
          <ActionButton
            icon={<Smile size={26} color="#6B7280" />}
            label="Stickers"
            disabled
            onPress={() => comingSoon('Stickers')}
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
