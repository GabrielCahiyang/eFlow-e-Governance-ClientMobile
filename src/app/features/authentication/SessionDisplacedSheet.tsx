import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Check from "lucide-react-native/icons/check";
import Clock3 from "lucide-react-native/icons/clock-3";
import ShieldAlert from "lucide-react-native/icons/shield-alert";
import ShieldCheck from "lucide-react-native/icons/shield-check";
import Smartphone from "lucide-react-native/icons/smartphone";
import X from "lucide-react-native/icons/x";
import { useAppearance, useTheme } from "../../components/ui/Appearance";
import {
  Button,
  DetailGroup,
  ErrorState,
  Field,
  LabelValue,
  Notice,
  Sheet,
  withOpacity,
} from "../../components/ui";
import { Text } from "../../components/ui/Typography";
import { useToast } from "../../components/ui/Toast";
import { useAction } from "../../shared/useAction";
import { formatManilaDateTime } from "../../../core/web/app/shared/calendarDisplay";
import { formatMinutesDuration } from "../../../core/web/app/shared/systemRuntimeConfig";
import {
  confirmUnrecognizedMobileSignIn,
  reportUnrecognizedMobileSignIn,
  type SessionDisplacementNotice,
} from "./nativeSessionSecurity";

const MAX_REPORT_NOTE = 300;

export interface SessionDisplacedSheetProps {
  notice: SessionDisplacementNotice | null;
  onDismiss: () => void;
}

/**
 * Native bottom sheet presented when a mobile session is displaced by another
 * device, force-signed out by an Admin, reported as unrecognized, or expired due
 * to inactivity. Includes 1-tap unrecognized sign-in reporting (revoking all
 * sessions and alerting Admins in Web's ReportedSignInsTab).
 */
export function SessionDisplacedSheet({
  notice,
  onDismiss,
}: SessionDisplacedSheetProps) {
  const palette = useTheme();
  const { isDark } = useAppearance();
  const { toast } = useToast();
  const action = useAction({ requireAccess: false });

  const [reportOpen, setReportOpen] = useState(false);
  const [note, setNote] = useState("");
  const [reported, setReported] = useState(false);

  useEffect(() => {
    setReportOpen(false);
    setNote("");
    setReported(false);
    action.clear();
  }, [notice?.incidentId, notice?.reason, notice?.occurredAt]);

  if (!notice) return null;

  const isSignedInElsewhere = notice.reason === "signed_in_elsewhere";
  const isInactivity = notice.reason === "inactivity";
  const isAdminForce = notice.reason === "admin_force_signout";
  const isReported =
    reported || notice.reason === "reported_unrecognized";
  const canReport = Boolean(
    isSignedInElsewhere &&
      !isReported &&
      notice.incidentId &&
      notice.reportToken,
  );
  const timestamp = formatManilaDateTime(notice.occurredAt, "");
  const insetSurface = isDark
    ? withOpacity(palette.background, 0.72)
    : "#f7f9fd";

  const title = isReported
    ? "All sessions signed out"
    : isSignedInElsewhere
      ? "Signed in on another device"
      : isAdminForce
        ? "Signed out across all devices"
        : "Signed out due to inactivity";

  const subtitle = isReported
    ? "Security report sent to Admin"
    : isSignedInElsewhere
      ? "Single active session protection"
      : isAdminForce
        ? "Ended by System Admin"
        : "Automatic inactivity timeout";

  const handleConfirmSelf = () => {
    if (action.busy) return;
    if (notice.incidentId && notice.reportToken) {
      void confirmUnrecognizedMobileSignIn({
        incidentId: notice.incidentId,
        token: notice.reportToken,
      });
    }
    onDismiss();
  };

  const handleReportUnrecognized = () => {
    if (!notice.incidentId || !notice.reportToken || action.busy) return;
    void action.run(async () => {
      await reportUnrecognizedMobileSignIn({
        incidentId: notice.incidentId!,
        token: notice.reportToken!,
        note: note.trim(),
      });
      setReported(true);
      setReportOpen(false);
      toast(
        "Unrecognized sign-in reported. All sessions signed out and Admin alerted.",
        "success",
      );
    });
  };

  const noteRatio = note.length / MAX_REPORT_NOTE;
  const counterColor =
    noteRatio >= 1
      ? palette.danger
      : noteRatio >= 0.85
        ? palette.warning
        : palette.mutedLabel;

  const renderFooter = () => {
    if (isReported || !canReport) {
      return (
        <Button
          disabled={action.busy}
          icon={<Check size={16} color={palette.onPrimary} />}
          onPress={onDismiss}
        >
          Back to sign in
        </Button>
      );
    }

    if (reportOpen) {
      return (
        <View style={{ gap: 8 }}>
          <Button
            variant="danger"
            busy={action.busy}
            icon={<ShieldAlert size={16} color={palette.onDanger} />}
            onPress={handleReportUnrecognized}
          >
            Report & sign out all devices
          </Button>
          <Button
            variant="outline"
            disabled={action.busy}
            icon={<X size={16} color={palette.primary} />}
            onPress={() => {
              action.clear();
              setReportOpen(false);
            }}
          >
            Cancel
          </Button>
        </View>
      );
    }

    return (
      <View style={{ gap: 8 }}>
        <Button
          variant="danger"
          disabled={action.busy}
          icon={<ShieldAlert size={16} color={palette.onDanger} />}
          onPress={() => {
            action.clear();
            setReportOpen(true);
          }}
        >
          Not you? Report unrecognized sign-in
        </Button>
        <Button
          variant="outline"
          disabled={action.busy}
          icon={<Check size={16} color={palette.primary} />}
          onPress={handleConfirmSelf}
        >
          That was me — back to sign in
        </Button>
      </View>
    );
  };

  return (
    <Sheet
      open
      title={title}
      description={subtitle}
      busy={action.busy}
      onClose={() => {
        if (!action.busy) onDismiss();
      }}
      footer={renderFooter()}
    >
      {!!action.error && <ErrorState context="action" error={action.error} />}

      {isReported ? (
        <Notice tone="danger">
          An unrecognized sign-in was reported on your account. Every active
          session has been signed out and your System Admin has been alerted.
          Change your password before signing back in.
        </Notice>
      ) : isSignedInElsewhere ? (
        <Notice tone="danger">
          {notice.newDevice
            ? `Your account was signed in on ${notice.newDevice}, so this device was automatically signed out.`
            : "Your account was signed in on another browser or device, so this device was automatically signed out."}
        </Notice>
      ) : isAdminForce ? (
        <Notice tone="danger">
          {notice.supportEmail
            ? `A System Admin ended all active sessions for your account. Sign in again if your account is active, or contact ${notice.supportEmail}.`
            : "A System Admin ended all active sessions for your account. Sign in again if your account is active, or contact your System Admin."}
        </Notice>
      ) : (
        <Notice tone="warning">
          {notice.timeoutMinutes
            ? `You were automatically signed out after ${formatMinutesDuration(
                notice.timeoutMinutes,
              )} without activity to protect LGU data.`
            : "You were automatically signed out due to inactivity to protect LGU data."}
        </Notice>
      )}

      {(notice.newDevice || notice.displacedDevice || timestamp) && (
        <View
          style={[
            styles.metaCard,
            { backgroundColor: insetSurface, borderColor: palette.border },
          ]}
        >
          <View style={styles.metaHeader}>
            {isInactivity ? (
              <Clock3 size={15} color={palette.warning} />
            ) : isReported ? (
              <ShieldCheck size={15} color={palette.danger} />
            ) : (
              <Smartphone size={15} color={palette.primary} />
            )}
            <Text style={[styles.metaTitle, { color: palette.text }]}>
              Session details
            </Text>
          </View>
          <DetailGroup inset={false}>
            {!!notice.newDevice && (
              <LabelValue label="New sign-in device" value={notice.newDevice} />
            )}
            {!!notice.displacedDevice && (
              <LabelValue
                label="Signed-out device"
                value={notice.displacedDevice}
              />
            )}
            {!!timestamp && (
              <LabelValue label="Time (Asia/Manila)" value={timestamp} />
            )}
          </DetailGroup>
        </View>
      )}

      {isSignedInElsewhere && !isReported && !reportOpen && (
        <Notice>
          eFlow allows one active session per account at a time. If you do not
          recognize this sign-in, tap the report button below to immediately
          revoke all sessions and alert your Admin.
        </Notice>
      )}

      {canReport && reportOpen && (
        <View style={{ gap: 6 }}>
          <Notice tone="warning">
            Reporting immediately signs out every active session on your account
            and logs a high-priority incident for your System Admin.
          </Notice>
          <Field
            label="Optional details for Admin"
            placeholder="e.g., I was not using eFlow on Chrome at that time"
            value={note}
            onChangeText={setNote}
            maxLength={MAX_REPORT_NOTE}
            editable={!action.busy}
            multiline
          />
          <Text style={[styles.counter, { color: counterColor }]}>
            {note.length.toLocaleString()} / {MAX_REPORT_NOTE.toLocaleString()}
          </Text>
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  metaCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  metaHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  metaTitle: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  counter: {
    fontSize: 11.5,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
});
