import { useRef, useState } from "react";
import Check from "lucide-react-native/icons/check";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import { Button, ErrorState, Field, Notice, Sheet } from "../../components/ui";
import { useTheme } from "../../components/ui/Appearance";
import { useToast } from "../../components/ui/Toast";
import { useAction } from "../../shared/useAction";
import { formDraftKey, useRetainedDraft } from "../../shared/formDraftMemory";
import {
  PublicMessageError,
  isDeterministicRejection,
} from "../../shared/userMessages";
import { useFacts } from "../../shared/useFacts";
import { supabase } from "../../../platform/supabase";
import { draftStore } from "../../../platform/draftStore";
import { nativeWindow } from "../../../platform/webRuntime";
import { WORKFLOWS_CHANGED_EVENT } from "../../../core/web/app/features/workflows/services/workflowService";
import type { EvidenceFile } from "../../../platform/evidenceFiles";
import { EvidencePicker, evidenceIssue } from "./EvidencePicker";
import { fetchWorkTree } from "../../../core/web/app/features/nested-work/services/workTreeService";
import type { WorkTreeSnapshot } from "../../../core/web/app/features/nested-work/types";

import { completionMode } from "./branchInspector";
import { subtaskDependencies } from "./subtaskDependencies";
import { uploadEvidenceFile } from "./taskEvidence";
import { assertWorkAcceptanceAvailable, fetchWorkFinancialClearance } from "../budget";

type Attachment = {
  fileName: string;
  filePath: string;
  fileSize: number;
  mimeType: string;
};
type Attempt = {
  id: string;
  note: string;
  attachments: Attachment[];
  files?: EvidenceFile[];
};
export function SubtaskCompletionSheet({
  node,
  actorId,
  rootId,
  projectId,
  officeId,
  onClose,
  onSaved,
}: {
  node: { id: string; title: string };
  actorId: string;
  rootId: string;
  projectId: string;
  officeId: string | null;
  onClose: () => void;
  onSaved: (tree: WorkTreeSnapshot) => Promise<void>;
}) {
  const palette = useTheme();
  const [locked, setLocked] = useState(false),
    [committed, setCommitted] = useState(false),
    [stage, report] = useState("");
  const local = useRef<Attempt | null>(null);
  const { toast } = useToast();
  const action = useAction();
  const [draft, updateDraft, clearDraft] = useRetainedDraft(
    formDraftKey(actorId, "subtask-complete:" + node.id),
    true,
    () => ({
      note: "",
      files: [] as EvidenceFile[],
    }),
  );
  const { note, files } = draft;
  const close = () => {
    if (action.busy) return;
    action.clear();
    onClose();
  };
  const scope = "complete-subtask:" + node.id;
  const recovery = useFacts(scope + ":" + actorId, () =>
    draftStore.get<Attempt>(actorId, scope),
  );
  const frozen = locked || !!recovery.data;
  async function complete() {
    const { data, error } = await supabase.auth.getSession();
    if (error || data.session?.user.id !== actorId)
      throw new PublicMessageError("Sign in with the same account to finish this subtask.");
    if (!committed) {
      let attempt = recovery.data || local.current;
      const needsUpload =
        attempt?.files && attempt.attachments.length < attempt.files.length;
      {
        const tree = await fetchWorkTree(rootId);
        const current = tree.nodes.find((item) => item.id === node.id);
        if (current && current.status !== "completed") {
          const dependencies = subtaskDependencies(tree, current);
          if (!dependencies.known)
            throw new PublicMessageError("Subtask dependencies could not be verified. Refresh before completing this subtask.");
          if (dependencies.pendingCount > 0 || dependencies.missingCount > 0)
            throw new PublicMessageError("Complete all prerequisite subtasks before completing this subtask.");
        }
        if (
          tree.root.id !== rootId ||
          tree.root.project !== projectId ||
          tree.root.office !== officeId ||
          (completionMode(tree, node.id, actorId) !== "direct" &&
            (!attempt ||
              needsUpload ||
              !tree.nodes.some(
                (item) => item.id === node.id && item.status === "completed",
              )))
        )
          throw new PublicMessageError(
            "Current access does not permit direct completion of this subtask.",
          );
      }
      await assertWorkAcceptanceAvailable(rootId, node.id);
      if (!attempt) {
        if (note.length > 3000)
          throw new PublicMessageError("Use 3,000 characters or fewer.");
        const issue = evidenceIssue(files);
        if (issue) throw new PublicMessageError(issue);
        attempt = {
          id: crypto.randomUUID(),
          note: note.trim(),
          attachments: [],
          files,
        };
        await draftStore.set(actorId, scope, attempt);
        local.current = attempt;
      }
      const hadRecovery = !!recovery.data;
      let completedNow = false;
      let submittedForApproval = false;
      setLocked(true);
      try {
        for (
          let index = attempt.attachments.length;
          index < (attempt.files?.length || 0);
          index++
        ) {
          const file = attempt.files![index];
          report(
            `Uploading file ${index + 1} of ${attempt.files!.length} · ${file.name}`,
          );
          const path = `subtasks/${node.id}/${attempt.id}/${index}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
          attempt.attachments.push(await uploadEvidenceFile(path, file));
          await draftStore.set(actorId, scope, attempt);
        }
        report("Recording completion");
        const result = await supabase.rpc("complete_subitem", {
          p_subtask_id: node.id,
          p_completion: {
            id: attempt.id,
            note: attempt.note,
            attachments: attempt.attachments,
          },
        });
        if (result.error)
          throw Object.assign(new Error(result.error.message), {
            code: result.error.code,
          });
        completedNow = result.data?.status === "completed";
        const clearance = completedNow
          ? undefined
          : await fetchWorkFinancialClearance(rootId, node.id);
        submittedForApproval = Boolean(
          clearance?.completionSubmitted && !clearance?.workAccepted,
        );
        if (
          result.data?.id !== node.id ||
          (!completedNow &&
            !clearance?.workAccepted &&
            !clearance?.completionSubmitted)
        )
          throw new PublicMessageError(
            "Completion could not be verified. Retry the saved request.",
          );
      } catch (err) {
        if (!hadRecovery && isDeterministicRejection(err)) {
          await draftStore.remove(actorId, scope).catch(() => {});
          local.current = null;
          setLocked(false);
          report("");
        }
        throw err;
      }
      clearDraft();
      setCommitted(true);
      await draftStore.remove(actorId, scope).catch(() => {});
      nativeWindow.dispatchEvent({ type: "eflow:work-updated" });
      nativeWindow.dispatchEvent({ type: WORKFLOWS_CHANGED_EVENT });
      toast(
        completedNow
          ? "Subtask completed."
          : submittedForApproval
            ? "Submitted for approval."
            : "Work recorded. Any outstanding financial clearance remains required.",
        "success",
      );
    }
    try {
      await onSaved(await fetchWorkTree(rootId));
    } catch {
      throw new PublicMessageError("Subtask completed. The work list could not refresh.");
    }
  }
  return (
    <Sheet
      actionError={action.error}
      open
      title="Complete subtask"
      busy={action.busy}
      onClose={close}
    >
      <Notice>
        {node.title}. Budgeted work stays incomplete until required receipts, cash returns and settlement are cleared. The parent task still goes through final review.
      </Notice>
      {!frozen && (
        <>
          <Field
            label="Completion note"
            value={note}
            onChangeText={(next) => updateDraft({ note: next })}
            multiline
          />
          <EvidencePicker
            files={files}
            onChange={(next) => updateDraft({ files: next })}
            disabled={action.busy}
            run={(pick) => void action.run(pick)}
          />
        </>
      )}
      {!!stage && <Notice>{stage}</Notice>}
      {!!recovery.error && (
        <ErrorState
          error={recovery.error}
          retry={() => void recovery.refresh()}
        />
      )}
      <Button
        busy={action.busy}
        disabled={recovery.loading || !!recovery.error}
        icon={
          committed ? (
            <RefreshCw size={16} color={palette.onPrimary} />
          ) : (
            <Check size={16} color={palette.onPrimary} />
          )
        }
        onPress={() => void action.run(complete, "", close)}
      >
        {committed ? "Refresh work list" : "Mark as complete"}
      </Button>
    </Sheet>
  );
}
