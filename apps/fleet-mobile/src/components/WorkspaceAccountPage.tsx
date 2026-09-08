import {
  getAuthUserDisplayName,
  type AuthSessionUser,
} from "@project-fleet/shared";
import { SymbolView } from "expo-symbols";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { colors, shadows } from "@/constants/theme";

import { PushNotificationSettingsCard } from "./PushNotificationSettingsCard";

interface WorkspaceAccountPageProps {
  errorMessage?: string | null;
  loading: boolean;
  onSignOut(): void;
  roleLabel: string;
  sessionDescription: string;
  subtitle: string;
  user: AuthSessionUser | null;
}

/**
 * Shared account layout for operational roles. Role-specific copy is passed
 * as data, so dispatcher and logist retain an identical visual hierarchy.
 */
export function WorkspaceAccountPage({
  errorMessage = null,
  loading,
  onSignOut,
  roleLabel,
  sessionDescription,
  subtitle,
  user,
}: WorkspaceAccountPageProps) {
  const phone = user && "phone" in user ? user.phone : null;
  const email = user && "email" in user ? user.email : null;

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      style={styles.scroll}
    >
      <View style={styles.header}>
        <Text style={styles.title}>Акаунт</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>
      </View>

      <View style={styles.profileCard}>
        <View style={styles.profileIcon}>
          <SymbolView
            fallback={<Text style={styles.profileIconFallback}>●</Text>}
            name={{ android: "person", ios: "person.fill", web: "person" }}
            size={25}
            tintColor={colors.primary}
          />
        </View>
        <View style={styles.profileCopy}>
          <Text numberOfLines={1} style={styles.profileName}>
            {user ? getAuthUserDisplayName(user) : roleLabel}
          </Text>
          <Text style={styles.profileRole}>{roleLabel}</Text>
        </View>
      </View>

      <View style={styles.contactCard}>
        <Text style={styles.contactTitle}>Контактні дані</Text>
        <AccountInfoRow icon="phone" label="Телефон" value={formatPhone(phone)} />
        <View style={styles.contactDivider} />
        <AccountInfoRow
          icon="envelope"
          label="Електронна пошта"
          value={email ?? "Не вказано"}
        />
      </View>

      <PushNotificationSettingsCard />

      {errorMessage ? (
        <View accessibilityRole="alert" style={styles.errorCard}>
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      ) : null}

      <View style={styles.actionsSpacer} />

      <Pressable
        accessibilityLabel="Вийти з акаунта"
        accessibilityRole="button"
        accessibilityState={{ disabled: loading }}
        disabled={loading}
        onPress={onSignOut}
        style={({ pressed }) => [
          styles.signOutButton,
          pressed && !loading && styles.pressed,
          loading && styles.disabled,
        ]}
      >
        <View style={styles.signOutIcon}>
          <SymbolView
            fallback={<Text style={styles.signOutIconFallback}>↩</Text>}
            name={{
              android: "logout",
              ios: "rectangle.portrait.and.arrow.right",
              web: "logout",
            }}
            size={21}
            tintColor={colors.danger}
          />
        </View>
        <View style={styles.signOutCopy}>
          <Text style={styles.signOutTitle}>
            {loading ? "Вихід…" : "Вийти з акаунта"}
          </Text>
          <Text style={styles.signOutText}>{sessionDescription}</Text>
        </View>
        <Text style={styles.signOutChevron}>›</Text>
      </Pressable>
    </ScrollView>
  );
}

function AccountInfoRow({
  icon,
  label,
  value,
}: {
  icon: "envelope" | "phone";
  label: string;
  value: string;
}) {
  return (
    <View style={styles.contactRow}>
      <SymbolView
        fallback={<Text style={styles.contactIconFallback}>•</Text>}
        name={
          icon === "phone"
            ? { android: "phone", ios: "phone", web: "phone" }
            : { android: "email", ios: "envelope", web: "email" }
        }
        size={18}
        tintColor={colors.textMuted}
      />
      <View style={styles.contactCopy}>
        <Text style={styles.contactLabel}>{label}</Text>
        <Text numberOfLines={1} style={styles.contactValue}>
          {value}
        </Text>
      </View>
    </View>
  );
}

const formatPhone = (value: string | null | undefined) => {
  if (!value) return "Не вказано";
  const digits = value.replace(/\D/g, "").replace(/^38/, "");
  if (digits.length === 10) {
    return `+38 (${digits.slice(0, 3)}) ${digits.slice(3, 6)} ${digits.slice(6, 8)} ${digits.slice(8)}`;
  }
  return value;
};

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    gap: 14,
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 20,
  },
  header: { paddingHorizontal: 2, paddingBottom: 2 },
  title: {
    color: colors.text,
    fontSize: 24,
    fontWeight: "800",
    letterSpacing: -0.35,
  },
  subtitle: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: "600",
  },
  profileCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    padding: 14,
    ...shadows.card,
  },
  profileIcon: {
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 17,
    backgroundColor: colors.primarySoft,
  },
  profileIconFallback: {
    color: colors.primary,
    fontSize: 22,
    fontWeight: "800",
  },
  profileCopy: { flex: 1, minWidth: 0 },
  profileName: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "800",
    lineHeight: 22,
  },
  profileRole: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: "700",
  },
  contactCard: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    padding: 14,
    ...shadows.card,
  },
  contactTitle: { color: colors.text, fontSize: 16, fontWeight: "800" },
  contactRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  contactIconFallback: { color: colors.textMuted, fontSize: 18 },
  contactCopy: { flex: 1, minWidth: 0 },
  contactLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
  },
  contactValue: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: "700",
  },
  contactDivider: { height: 1, backgroundColor: colors.borderSubtle },
  errorCard: {
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 16,
    backgroundColor: colors.dangerSurface,
    padding: 12,
  },
  errorText: {
    color: colors.dangerStrong,
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 19,
  },
  actionsSpacer: { flex: 1, minHeight: 18 },
  signOutButton: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 18,
    backgroundColor: colors.dangerSurface,
    padding: 14,
  },
  signOutIcon: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  signOutIconFallback: {
    color: colors.danger,
    fontSize: 21,
    fontWeight: "800",
  },
  signOutCopy: { flex: 1, minWidth: 0 },
  signOutTitle: { color: colors.dangerStrong, fontSize: 15, fontWeight: "800" },
  signOutText: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: "600",
  },
  signOutChevron: {
    color: colors.danger,
    fontSize: 26,
    fontWeight: "400",
    lineHeight: 28,
  },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.55 },
});
