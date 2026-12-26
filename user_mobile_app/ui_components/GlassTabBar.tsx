import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, FONTS, RADIUS, SPACING } from '@/design_theme/theme';

type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

/**
 * The design's floating tab bar: a rounded glass bar above the bottom edge, with the
 * selected tab in a dark-blue rounded block. Each tab keeps its accessibility label and
 * is announced as a tab with its selected state. Used by app/(app)/(tabs)/_layout.tsx;
 * tab screens pass `tabs` to Screen so their last item is not hidden under it.
 */
export function GlassTabBar({ state, descriptors, navigation }: TabBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, SPACING.sm) + SPACING.sm }]}>
      <View style={styles.bar} accessibilityRole="tablist">
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const focused = state.index === index;
          const label = typeof options.title === 'string' ? options.title : route.name;
          const color = focused ? COLORS.onPrimaryContainer : COLORS.textSecondary;
          const onPress = () => {
            const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
          };
          return (
            <Pressable
              key={route.key}
              onPress={onPress}
              onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
              style={({ pressed }) => [styles.item, focused && styles.itemOn, pressed && !focused && { opacity: 0.7 }]}
              accessibilityRole="tab"
              accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
              accessibilityState={{ selected: focused }}>
              {options.tabBarIcon?.({ focused, color, size: 22 })}
              <Text style={[styles.label, { color }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: SPACING.lg, alignItems: 'center' },
  bar: {
    flexDirection: 'row', width: '100%', maxWidth: 600, padding: SPACING.sm, gap: SPACING.xs,
    backgroundColor: COLORS.tabBar, borderRadius: RADIUS.xxl, borderWidth: 1, borderColor: COLORS.surfaceBorder,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 56, borderRadius: RADIUS.xl },
  itemOn: { backgroundColor: COLORS.primaryContainer },
  label: { fontFamily: FONTS.semibold, fontSize: 12 },
});
