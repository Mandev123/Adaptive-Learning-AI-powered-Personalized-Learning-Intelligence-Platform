import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";

interface FadeSlideInProps {
  children: ReactNode;
  delay?: number;
  duration?: number;
  offset?: number;
  style?: StyleProp<ViewStyle>;
}

/** Smooth native entrance transition for screen sections and cards. */
export function FadeSlideIn({
  children,
  delay = 0,
  duration = 420,
  offset = 16,
  style,
}: FadeSlideInProps) {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(offset)).current;

  useEffect(() => {
    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [delay, duration, opacity, translateY]);

  return (
    <Animated.View style={[style, { opacity, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

interface ScalePressableProps extends Omit<PressableProps, "style"> {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  activeScale?: number;
}

/** Tactile spring-animated button/card wrapper for responsive mobile feedback. */
export function ScalePressable({
  children,
  style,
  activeScale = 0.97,
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}: ScalePressableProps) {
  const scale = useRef(new Animated.Value(1)).current;

  function handleIn(e: Parameters<NonNullable<PressableProps["onPressIn"]>>[0]) {
    if (!disabled) {
      Animated.spring(scale, {
        toValue: activeScale,
        useNativeDriver: true,
        speed: 36,
        bounciness: 4,
      }).start();
    }
    onPressIn?.(e);
  }

  function handleOut(e: Parameters<NonNullable<PressableProps["onPressOut"]>>[0]) {
    Animated.spring(scale, {
      toValue: 1,
      useNativeDriver: true,
      speed: 24,
      bounciness: 6,
    }).start();
    onPressOut?.(e);
  }

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        {...rest}
        disabled={disabled}
        onPressIn={handleIn}
        onPressOut={handleOut}
        style={style}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

interface AnimatedProgressBarProps {
  percent: number;
  height?: number;
  trackColor?: string;
  fillColor?: string;
  style?: StyleProp<ViewStyle>;
}

/** Animated horizontal mastery/readiness progress bar. */
export function AnimatedProgressBar({
  percent,
  height = 10,
  trackColor = "#DCE5F3",
  fillColor = "#3B5BDB",
  style,
}: AnimatedProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, percent));
  const animWidth = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(animWidth, {
      toValue: clamped,
      duration: 650,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [animWidth, clamped]);

  const widthInterpolated = animWidth.interpolate({
    inputRange: [0, 100],
    outputRange: ["0%", "100%"],
  });

  return (
    <View
      style={[
        {
          height,
          borderRadius: height,
          backgroundColor: trackColor,
          overflow: "hidden",
        },
        style,
      ]}
    >
      <Animated.View
        style={{
          height: "100%",
          borderRadius: height,
          backgroundColor: fillColor,
          width: widthInterpolated,
        }}
      />
    </View>
  );
}

/** Graphical midnight-navy top aurora accents rendered safely behind content. */
export function AuroraDecor({ dark = false }: { dark?: boolean }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View
        style={[
          styles.orbTopRight,
          { backgroundColor: dark ? "rgba(59, 91, 219, 0.24)" : "rgba(59, 91, 219, 0.08)" },
        ]}
      />
      <View
        style={[
          styles.orbMidLeft,
          { backgroundColor: dark ? "rgba(14, 165, 233, 0.16)" : "rgba(14, 165, 233, 0.07)" },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  orbTopRight: {
    position: "absolute",
    top: -65,
    right: -45,
    width: 220,
    height: 220,
    borderRadius: 110,
  },
  orbMidLeft: {
    position: "absolute",
    top: 140,
    left: -70,
    width: 170,
    height: 170,
    borderRadius: 85,
  },
});
