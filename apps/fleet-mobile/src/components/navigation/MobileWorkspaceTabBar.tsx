import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  interpolateColor,
  type SharedValue,
  useAnimatedStyle,
} from 'react-native-reanimated';

import { colors, shadows } from '@/constants/theme';

export interface MobileWorkspaceTab {
  activeColor?: string;
  accessibilityLabel: string;
  fallback: string;
  icon: SymbolViewProps['name'];
  key: string;
  label: string;
}

interface MobileWorkspaceTabBarProps {
  activeIndex: number;
  compact?: boolean;
  flat?: boolean;
  onChange(index: number): void;
  onLayoutWidthChange(width: number): void;
  progress: SharedValue<number>;
  selectionColor?: SharedValue<string>;
  tabs: readonly MobileWorkspaceTab[];
  tight?: boolean;
  width: number;
}

const TAB_BAR_GAP = 4;
const TAB_BAR_PADDING = 4;

function MobileWorkspaceTabIcon({
  activeColor,
  fallback,
  icon,
  index,
  progress,
}: {
  activeColor: string;
  fallback: string;
  icon: SymbolViewProps['name'];
  index: number;
  progress: SharedValue<number>;
}) {
  const inactiveStyle = useAnimatedStyle(() => ({
    opacity: Math.min(Math.abs(progress.value - index), 1),
  }));
  const activeStyle = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(Math.abs(progress.value - index), 1),
  }));

  return (
    <View style={styles.iconBox}>
      <Animated.View style={[styles.iconLayer, inactiveStyle]}>
        <SymbolView
          fallback={<Text style={styles.iconFallback}>{fallback}</Text>}
          name={icon}
          size={19}
          tintColor={colors.textSecondary}
        />
      </Animated.View>
      <Animated.View style={[styles.iconLayer, activeStyle]}>
        <SymbolView
          fallback={
            <Text style={[styles.iconFallback, styles.iconFallbackActive]}>
              {fallback}
            </Text>
          }
          name={icon}
          size={19}
          tintColor={activeColor}
        />
      </Animated.View>
    </View>
  );
}

function MobileWorkspaceTabLabel({
  activeColor,
  index,
  label,
  progress,
}: {
  activeColor: string;
  index: number;
  label: string;
  progress: SharedValue<number>;
}) {
  const animatedStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      Math.min(Math.abs(progress.value - index), 1),
      [0, 1],
      [activeColor, colors.textSecondary],
    ),
  }));

  return (
    <Animated.Text
      maxFontSizeMultiplier={1.15}
      numberOfLines={1}
      style={[styles.label, animatedStyle]}
    >
      {label}
    </Animated.Text>
  );
}

export function MobileWorkspaceTabBar({
  activeIndex,
  compact = false,
  flat = false,
  onChange,
  onLayoutWidthChange,
  progress,
  selectionColor,
  tabs,
  tight = false,
  width,
}: MobileWorkspaceTabBarProps) {
  const indicatorStyle = useAnimatedStyle(() => {
    const padding = tight ? 2 : TAB_BAR_PADDING;
    const availableWidth = Math.max(
      width - padding * 2 - TAB_BAR_GAP * (tabs.length - 1),
      0,
    );
    const tabWidth = availableWidth / tabs.length;

    return {
      backgroundColor: selectionColor?.value ?? colors.primary,
      width: tabWidth,
      transform: [
        { translateX: progress.value * (tabWidth + TAB_BAR_GAP) },
      ],
    };
  });

  return (
    <View
      onLayout={(event) => onLayoutWidthChange(event.nativeEvent.layout.width)}
      style={[styles.tabBar, compact && styles.compactTabBar, flat && styles.flatTabBar, tight && styles.tightTabBar]}
    >
      <Animated.View
        pointerEvents="none"
        style={[styles.selectionIndicator, tight && styles.tightSelectionIndicator, indicatorStyle]}
      />

      {tabs.map((tab, index) => (
        <Pressable
          accessibilityLabel={tab.accessibilityLabel}
          accessibilityRole="tab"
          accessibilityState={{ selected: activeIndex === index }}
          hitSlop={6}
          key={tab.key}
          onPress={() => onChange(index)}
          style={({ pressed }) => [
            styles.tab,
            compact && styles.compactTab,
            pressed && styles.tabPressed,
          ]}
        >
          <MobileWorkspaceTabIcon
            activeColor={tab.activeColor ?? colors.onPrimary}
            fallback={tab.fallback}
            icon={tab.icon}
            index={index}
            progress={progress}
          />
          <MobileWorkspaceTabLabel
            activeColor={tab.activeColor ?? colors.onPrimary}
            index={index}
            label={tab.label}
            progress={progress}
          />
        </Pressable>
      ))}
    </View>
  );
}

export const mobileWorkspaceTabBarMetrics = {
  gap: TAB_BAR_GAP,
  padding: TAB_BAR_PADDING,
} as const;

const styles = StyleSheet.create({
  tabBar: {
    width: '100%',
    maxWidth: 356,
    alignSelf: 'center',
    position: 'relative',
    flexDirection: 'row',
    gap: TAB_BAR_GAP,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 26,
    backgroundColor: colors.surface,
    padding: TAB_BAR_PADDING,
    ...shadows.floating,
  },
  selectionIndicator: {
    position: 'absolute',
    top: TAB_BAR_PADDING,
    bottom: TAB_BAR_PADDING,
    left: TAB_BAR_PADDING,
    borderRadius: 22,
    backgroundColor: colors.primary,
  },
  tab: {
    flex: 1,
    zIndex: 1,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: 22,
  },
  compactTabBar: { maxWidth: 344, borderRadius: 24 },
  flatTabBar: { elevation: 0, shadowOpacity: 0 },
  tightTabBar: { padding: 2 },
  tightSelectionIndicator: { bottom: 2, left: 2, top: 2 },
  compactTab: { minHeight: 44, borderRadius: 20 },
  tabPressed: { opacity: 0.78 },
  iconBox: { width: 20, height: 20 },
  iconLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconFallback: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '900',
  },
  iconFallbackActive: { color: colors.onPrimary },
  label: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
  },
});
