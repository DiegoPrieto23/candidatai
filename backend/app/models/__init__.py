"""Tablas SQLAlchemy (sin lÃ³gica). Importar este paquete registra todas en `Base.metadata`."""

from app.models.agents import (
    AgentPermissionRule,
    AgentPreference,
    AgentRequest,
    AgentRun,
    AgentRunEvent,
    AgentTask,
    AssistantConversation,
    AssistantRequest,
    JobQuestionAnswer,
)
from app.models.applier import ApplicationAttempt
from app.models.base import Base
from app.models.companies import Company, CompanyResearch
from app.models.documents import (
    CoverLetterBrief,
    CvBrief,
    CvCorrection,
    Document,
    DocumentRender,
)
from app.models.events import Application, Event
from app.models.jobs import Job, JobExtraction, JobSighting
from app.models.matches import Match
from app.models.ops import McpCall, Task
from app.models.process import Contact, Milestone, NetworkContact, ReceivedOffer
from app.models.profiles import ProfileAction, ProfileEdit, ProfileSuggestion, ProfileVersion
from app.models.prompts import UserPrompt
from app.models.replies import MessageDraft, Reply
from app.models.skills import ProjectIdea, SkillGapMark
from app.models.sources import (
    EmailMessage,
    MailSource,
    MailSourceChange,
    SearchRun,
    Source,
    SourceRun,
)

__all__ = [
    "AgentTask",
    "AssistantConversation",
    "AssistantRequest",
    "JobQuestionAnswer",
    "AgentPermissionRule",
    "AgentPreference",
    "AgentRequest",
    "AgentRun",
    "AgentRunEvent",
    "Application",
    "ApplicationAttempt",
    "Base",
    "Company",
    "CompanyResearch",
    "Contact",
    "CoverLetterBrief",
    "CvBrief",
    "CvCorrection",
    "Document",
    "DocumentRender",
    "EmailMessage",
    "Event",
    "Job",
    "JobExtraction",
    "JobSighting",
    "MailSource",
    "MailSourceChange",
    "Match",
    "McpCall",
    "MessageDraft",
    "Milestone",
    "NetworkContact",
    "ProfileAction",
    "ProfileEdit",
    "ProfileSuggestion",
    "ProfileVersion",
    "ProjectIdea",
    "ReceivedOffer",
    "Reply",
    "SkillGapMark",
    "SearchRun",
    "Source",
    "SourceRun",
    "Task",
    "UserPrompt",
]
