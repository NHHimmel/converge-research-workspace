"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonClasses } from "@/components/ui/button";

export interface InviteResponseButtonsProps {
  token: string;
}

interface ApiSuccessPayload {
  data?: {
    groupId?: string;
    invitationId?: string;
  };
  error?: {
    code?: string;
    message?: string;
  };
}

export function InviteResponseButtons({ token }: InviteResponseButtonsProps) {
  const router = useRouter();
  const [pendingAction, setPendingAction] = useState<"accept" | "decline" | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [declined, setDeclined] = useState(false);

  async function handleResponse(action: "accept" | "decline") {
    if (pendingAction !== null) {
      return;
    }

    setPendingAction(action);
    setErrorMessage(null);

    try {
      const response = await fetch(`/api/v1/invitations/${action}`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ token }),
      });

      const payload = (await response.json().catch(() => ({}))) as ApiSuccessPayload;

      if (!response.ok) {
        setErrorMessage(
          payload.error?.message ??
            `Unable to ${action} this invitation right now.`,
        );
        setPendingAction(null);
        return;
      }

      if (action === "accept" && payload.data?.groupId) {
        router.push(`/groups/${payload.data.groupId}`);
        router.refresh();
        return;
      }

      setDeclined(true);
      setPendingAction(null);
      router.refresh();
    } catch {
      setErrorMessage("A network error occurred. Please try again.");
      setPendingAction(null);
    }
  }

  if (declined) {
    return (
      <div className="space-y-4">
        <Alert variant="info" title="Invitation declined">
          You have declined this group invitation. No membership was created.
        </Alert>
        <Link
          href="/dashboard"
          className={buttonClasses({ variant: "secondary", size: "md" })}
        >
          Go to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {errorMessage ? (
        <Alert variant="error" title="Unable to process invitation">
          {errorMessage}
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="primary"
          size="md"
          isLoading={pendingAction === "accept"}
          loadingLabel="Accepting..."
          disabled={pendingAction !== null}
          onClick={() => void handleResponse("accept")}
        >
          Accept invitation
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="md"
          isLoading={pendingAction === "decline"}
          loadingLabel="Declining..."
          disabled={pendingAction !== null}
          onClick={() => void handleResponse("decline")}
        >
          Decline
        </Button>
      </div>
    </div>
  );
}
