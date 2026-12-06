import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import type { ProjectStatus } from "@/lib/validation/primitives";
import type { ProjectDetail } from "@/modules/projects/types";

export type ProjectHeaderTab =
  | "overview"
  | "papers"
  | "discussions"
  | "members"
  | "settings";

export interface ProjectHeaderNavProps {
  project: ProjectDetail;
  activeTab: ProjectHeaderTab;
}

const STATUS_LABELS: Record<ProjectStatus, string> = {
  exploring: "Exploring",
  literature_review: "Literature Review",
  research_planning: "Research Planning",
  experimentation: "Experimentation",
  completed: "Completed",
};

const STATUS_VARIANTS: Record<ProjectStatus, BadgeVariant> = {
  exploring: "neutral",
  literature_review: "accent",
  research_planning: "warning",
  experimentation: "accent",
  completed: "success",
};

export function ProjectHeaderNav({ project, activeTab }: ProjectHeaderNavProps) {
  const basePath = `/groups/${project.groupId}/projects/${project.id}`;
  const tabs: Array<{
    key: ProjectHeaderTab;
    label: string;
    href: string;
  }> = [
    { key: "overview", label: "Overview", href: basePath },
    { key: "papers", label: "Papers", href: `${basePath}/papers` },
    { key: "discussions", label: "Discussions", href: `${basePath}/discussions` },
    { key: "members", label: "Members", href: `${basePath}/members` },
    { key: "settings", label: "Settings", href: `${basePath}/settings` },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title={project.title}
        description={project.description ?? undefined}
        breadcrumbs={[
          { label: "Groups", href: "/groups" },
          { label: project.groupName, href: `/groups/${project.groupId}` },
          { label: project.title },
        ]}
        badge={
          <Badge variant={STATUS_VARIANTS[project.status]}>
            {STATUS_LABELS[project.status]}
          </Badge>
        }
      />

      <nav
        aria-label="Project navigation"
        className="flex flex-wrap gap-1 border-b border-border"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <Link
              key={tab.key}
              href={tab.href}
              aria-current={isActive ? "page" : undefined}
              className={[
                "-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition-colors",
                isActive
                  ? "border-crimson text-crimson"
                  : "border-transparent text-muted hover:border-border-strong hover:text-ink",
              ].join(" ")}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
