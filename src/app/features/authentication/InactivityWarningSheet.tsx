import { StyleSheet, View } from "react-native";
import Clock3 from "lucide-react-native/icons/clock-3";
import LogOut from "lucide-react-native/icons/log-out";
import ShieldCheck from "lucide-react-native/icons/shield-check";
import { useTheme } from "../../components/ui/Appearance";
import { Button, Notice, Sheet, withOpacity } from "../../components/ui";
import { Text } from "../../components/ui/Typography";
import { formatMinutesDuration } from "../../../core/web/app/shared/systemRuntimeConfig";
import { formatRemainingTime } from "../../../core/web/app/features/session-security/services/sessionTimeline";

export interface InactivityWarningSheetProps {
  open: boolean;
  remainingMs: number;
  timeoutMinutes: number;
  signingOut?: boolean;
  onStaySignedIn: () => void;
  onSignOut: () => void;
}

/**
 * Native countdown warning sheet displayed prior to automatic inactivity sign-out.
 */
export function InactivityWarningSheet({
  open,
  remainingMs,
  timeoutMinutes,
  signingOut = false,
  onStaySignedIn,
  onSignOut,
}: InactivityWarningSheetProps) {
  const palette = useTheme();
  if (!open) return null;

  const isCritical = remainingMs <= 30_000;
  const toneColor = isCritical ? palette.danger : palette.warning;
  const toneBg = isCritical ? palette.dangerSoft : palette.warningSoft;

  return (
    <Sheet
      open
      title="Your session is about to expire"
      description="Inactivity auto-sign-out protection"
      busy={signingOut}
      onClose={() => {
        if (!signingOut) onStaySignedIn();
      }}
      footer={
        <View style={{ gap: 8 }}>
          <Button
            disabled={signingOut}
            icon={<ShieldCheck size={16} color={palette.onPrimary} />}
            onPress={onStaySignedIn}
          >
            Stay signed in
          </Button>
          <Button
            variant="outline"
            busy={signingOut}
            icon={<LogOut size={16} color={palette.primary} />}
            onPress={onSignOut}
          >
            {signingOut ? "Signing out…" : "Sign out now"}
          </Button>
        </View>
      }
    >
      <View
        style={[
          styles.countdownCard,
          {
            backgroundColor: toneBg,
            borderColor: withOpacity(toneColor, 0.3),
          },
        ]}
      >
        <Clock3 size={20} color={toneColor} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.countdownLabel, { color: toneColor }]}>
            TIME REMAINING
          </Text>
          <Text style={[styles.countdownValue, { color: toneColor }]}>
            {formatRemainingTime(remainingMs)}
          </Text>
        </View>
      </View>

      <Notice>
        {`For LGU data protection, eFlow automatically signs out inactive sessions after ${formatMinutesDuration(
          timeoutMinutes,
        )} without user activity.`}
      </Notice>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  countdownCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  countdownLabel: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.7,
  },
  countdownValue: {
    fontSize: 22,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
});
