from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator

CustomerGradeLiteral = Literal["strong", "medium", "weak"]
CustomerRoleLiteral = Literal["installer", "contractor", "reseller", "end_user", "competitor"]
WaClassificationLiteral = Literal[
    "active_weekly",
    "active_periodic",
    "inactive_buyer",
    "potential_buyer",
    "unresponsive",
    "other",
]
PreferredChannelLiteral = Literal["whatsapp", "rubika", "eitaa", "telegram", "bale", "instagram"]
SocialPlatformLiteral = Literal["whatsapp", "rubika", "eitaa", "telegram", "bale", "instagram", "other"]


# --- Tags ---
class TagCreate(BaseModel):
    name: str = Field(min_length=1, max_length=95)
    category: Literal["product", "role", "vibe"] = "product"
    color: str = Field(default="#3b82f6", pattern=r"^#[0-9a-fA-F]{6}$")


class TagOut(TagCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


# --- Contacts ---
class ContactCreate(BaseModel):
    full_name: str | None = Field(default=None, max_length=250)
    role: str | None = Field(default=None, max_length=95)
    mobile: str | None = Field(default=None, max_length=40)
    notes: str | None = Field(default=None, max_length=2000)


class ContactOut(BaseModel):
    id: int
    business_id: int
    full_name: str | None
    role: str | None
    mobile_normalized: str | None
    notes: str | None
    google_resource_name: str | None = None
    google_created_by_crm: bool = False
    google_sync_status: str = "none"
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


# --- Social / Messaging Contacts ---
class SocialContactCreate(BaseModel):
    platform: SocialPlatformLiteral
    value: str = Field(min_length=1, max_length=160)
    note: str | None = Field(default=None, max_length=250)


class SocialContactUpdate(BaseModel):
    platform: SocialPlatformLiteral | None = None
    value: str | None = Field(default=None, min_length=1, max_length=160)
    note: str | None = Field(default=None, max_length=250)


class SocialContactOut(BaseModel):
    id: int
    business_id: int
    platform: str
    value: str
    note: str | None = None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


# --- Interactions ---
class InteractionCreate(BaseModel):
    contact_id: int | None = None
    status: Literal["answered", "followup", "no_answer", "not_interested", "callback", "irrelevant"] = "answered"
    summary: str = Field(min_length=1, max_length=5000)
    next_followup_at: datetime | None = None
    clear_followup: bool = False
    client_request_id: str | None = Field(default=None, max_length=64)


class InteractionOut(BaseModel):
    id: int
    business_id: int
    contact_id: int | None
    status: str
    summary: str
    next_followup_at: datetime | None
    created_by_name: str | None = None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


# --- Attachments ---
class AttachmentOut(BaseModel):
    id: int
    file_path: str
    caption: str | None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


# --- Businesses ---
class BusinessCreate(BaseModel):
    name: str | None = Field(default=None, max_length=250)
    city: str | None = Field(default=None, max_length=95)
    district: str | None = Field(default=None, max_length=95)
    address: str | None = Field(default=None, max_length=1000)
    phone: str | None = Field(default=None, max_length=120)
    source: str | None = Field(default=None, max_length=500)
    lead_source: str | None = Field(default=None, max_length=100)
    customer_grade: CustomerGradeLiteral | None = None
    customer_role: CustomerRoleLiteral | None = None
    preferred_channel: PreferredChannelLiteral | None = None
    extra_data: dict[str, Any] = Field(default_factory=dict)
    tag_ids: list[int] = Field(default_factory=list, max_length=50)
    folder_ids: list[int] = Field(default_factory=list, max_length=50)
    social_contacts: list[SocialContactCreate] = Field(default_factory=list, max_length=30)
    client_request_id: str | None = Field(default=None, max_length=64)

    @model_validator(mode="after")
    def check_name_or_phone(self):
        if not (self.name and self.name.strip()) and not (self.phone and self.phone.strip()):
            raise ValueError("حداقل یکی از فیلدهای «نام» یا «شماره تلفن» باید پر شود.")
        return self


class BusinessUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=250)
    city: str | None = Field(default=None, max_length=95)
    district: str | None = Field(default=None, max_length=95)
    address: str | None = Field(default=None, max_length=1000)
    phone: str | None = Field(default=None, max_length=120)
    source: str | None = Field(default=None, max_length=500)
    lead_source: str | None = Field(default=None, max_length=100)
    customer_grade: CustomerGradeLiteral | None = None
    customer_role: CustomerRoleLiteral | None = None
    preferred_channel: PreferredChannelLiteral | None = None
    wa_classification: WaClassificationLiteral | None = None
    wa_classification_manual: bool | None = None
    extra_data: dict[str, Any] | None = None
    social_contacts: list[SocialContactCreate] | None = Field(default=None, max_length=30)


class FolderOut(BaseModel):
    id: int
    name: str
    color: str = "blue"
    is_system: bool = False
    business_count: int = 0
    model_config = ConfigDict(from_attributes=True)


class BusinessListOut(BaseModel):
    id: int
    name: str | None
    city: str | None
    district: str | None
    phone_normalized: str | None
    source: str | None
    lead_source: str | None = None
    contact_suffix: str | None = None
    customer_grade: str | None = None
    customer_role: str | None = None
    preferred_channel: str | None = None
    stage: str = "active"
    wa_tier: str | None = None
    wa_first_msg_date: datetime | None = None
    wa_last_msg_date: datetime | None = None
    wa_last_customer_date: datetime | None = None
    wa_last_out_msg_date: datetime | None = None
    wa_last_payment_date: datetime | None = None
    wa_classification: str | None = None
    wa_classification_manual: bool = False
    wa_days_inactive: int | None = None
    wa_last_sender: str | None = None
    wa_needs_reply: bool = False
    wa_priority_score: int = 0
    google_sync_status: str = "none"
    avatar_path: str | None
    owner_id: int | None = None
    created_by_name: str | None = None
    tags: list[TagOut] = []
    folders: list[FolderOut] = []
    social_contacts: list[SocialContactOut] = []
    next_followup_at: datetime | None = None
    followup_bucket: Literal["overdue", "today", "upcoming"] | None = None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


class AllContactsListResponse(BaseModel):
    items: list[BusinessListOut]
    total_filtered: int
    total_active: int
    counts_by_grade: dict[str, int] = Field(default_factory=dict)
    counts_by_role: dict[str, int] = Field(default_factory=dict)
    counts_by_channel: dict[str, int] = Field(default_factory=dict)
    available_suffixes: list[str] = Field(default_factory=list)


class FolderCreate(BaseModel):
    name: str = Field(min_length=1, max_length=115)
    color: Literal["emerald", "slate", "cyan", "orange", "blue", "amber", "purple", "rose"] = "blue"


class BusinessFoldersUpdate(BaseModel):
    folder_ids: list[int] = Field(default_factory=list, max_length=50)


class PoolBulkFoldersRequest(BaseModel):
    business_ids: list[int] = Field(min_length=1, max_length=500)
    add_folder_ids: list[int] = Field(default_factory=list, max_length=50)
    remove_folder_ids: list[int] = Field(default_factory=list, max_length=50)


class WhatsAppMessageOut(BaseModel):
    id: int
    business_id: int
    ts: str | None = None
    from_me: bool = False
    msg_type: str = "text"
    text: str | None = None
    model_config = ConfigDict(from_attributes=True)


class WhatsAppMessagesPageOut(BaseModel):
    items: list[WhatsAppMessageOut]
    total: int
    business_id: int
    business_name: str | None = None
    phone_normalized: str | None = None


class BusinessDetailOut(BusinessListOut):
    address: str | None
    extra_data: dict[str, Any]
    created_by_name: str | None = None
    google_resource_name: str | None = None
    google_created_by_crm: bool = False
    google_sync_status: str = "none"
    folders: list[FolderOut] = []
    message_count: int = 0
    contacts: list[ContactOut] = []
    interactions: list[InteractionOut] = []
    attachments: list[AttachmentOut] = []
    catalog_events: list["CatalogLinkEventOut"] = []


# --- Pool ---
class PoolBusinessOut(BaseModel):
    id: int
    name: str | None
    city: str | None
    district: str | None
    phone_normalized: str | None
    source: str | None
    lead_source: str | None = None
    contact_suffix: str | None = None
    customer_grade: str | None = None
    customer_role: str | None = None
    preferred_channel: str | None = None
    stage: str = "pool"
    wa_tier: str | None = None
    wa_first_msg_date: datetime | None = None
    wa_last_msg_date: datetime | None = None
    wa_last_customer_date: datetime | None = None
    wa_last_out_msg_date: datetime | None = None
    wa_last_payment_date: datetime | None = None
    wa_classification: str | None = None
    wa_classification_manual: bool = False
    wa_days_inactive: int | None = None
    wa_last_sender: str | None = None
    wa_needs_reply: bool = False
    wa_priority_score: int = 0
    google_sync_status: str = "none"
    owner_id: int | None = None
    tags: list[TagOut] = []
    folders: list[FolderOut] = []
    message_count: int = 0
    last_messages_preview: str | None = None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


class PoolListResponse(BaseModel):
    items: list[PoolBusinessOut]
    total_filtered: int
    total_pool: int
    past_buyers: int
    warm_inquiries: int
    unanswered: int
    unassigned_count: int = 0
    counts_by_classification: dict[str, int] = Field(default_factory=dict)
    available_suffixes: list[str] = Field(default_factory=list)


class PhonebookBusinessOut(BaseModel):
    id: int
    name: str | None
    city: str | None = None
    district: str | None = None
    phone_normalized: str | None
    source: str | None = None
    lead_source: str | None = None
    contact_suffix: str | None = None
    customer_grade: str | None = None
    customer_role: str | None = None
    preferred_channel: str | None = None
    stage: str = "phonebook"
    google_sync_status: str = "none"
    owner_id: int | None = None
    tags: list[TagOut] = []
    folders: list[FolderOut] = []
    phones: list[str] = Field(default_factory=list)
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


class PhonebookListResponse(BaseModel):
    items: list[PhonebookBusinessOut]
    total_filtered: int
    total_phonebook: int
    untagged_count: int
    available_suffixes: list[str] = Field(default_factory=list)


class PhonebookImportGoogleRequest(BaseModel):
    refresh_google: bool = False


class PhonebookBulkActionRequest(BaseModel):
    business_ids: list[int] = Field(min_length=1, max_length=500)
    action: Literal["update_meta", "promote_active", "move_to_pool", "archive"] = "update_meta"
    add_tags: list[str] = Field(default_factory=list, max_length=30)
    remove_tags: list[str] = Field(default_factory=list, max_length=30)
    add_folder_ids: list[int] = Field(default_factory=list, max_length=50)
    remove_folder_ids: list[int] = Field(default_factory=list, max_length=50)
    lead_source: str | None = Field(default=None, max_length=100)
    set_lead_source: bool = False
    customer_grade: CustomerGradeLiteral | None = None
    set_customer_grade: bool = False
    customer_role: CustomerRoleLiteral | None = None
    set_customer_role: bool = False
    preferred_channel: PreferredChannelLiteral | None = None
    set_preferred_channel: bool = False
    schedule_for_today: bool = True


class PoolClaimRequest(BaseModel):
    business_ids: list[int] = Field(min_length=1, max_length=100)
    schedule_for_today: bool = True
    folder_ids: list[int] | None = None
    customer_grade: CustomerGradeLiteral | None = None
    set_customer_grade: bool = False
    customer_role: CustomerRoleLiteral | None = None
    set_customer_role: bool = False
    preferred_channel: PreferredChannelLiteral | None = None
    set_preferred_channel: bool = False


class BusinessesBulkQualifyRequest(BaseModel):
    business_ids: list[int] = Field(min_length=1, max_length=500)
    add_folder_ids: list[int] = Field(default_factory=list, max_length=50)
    remove_folder_ids: list[int] = Field(default_factory=list, max_length=50)
    customer_grade: CustomerGradeLiteral | None = None
    set_customer_grade: bool = False
    customer_role: CustomerRoleLiteral | None = None
    set_customer_role: bool = False
    preferred_channel: PreferredChannelLiteral | None = None
    set_preferred_channel: bool = False
    wa_classification: WaClassificationLiteral | None = None
    set_wa_classification: bool = False
    lead_source: str | None = Field(default=None, max_length=100)
    set_lead_source: bool = False


class BusinessesBulkFollowupRequest(BaseModel):
    business_ids: list[int] = Field(min_length=1, max_length=500)
    next_followup_at: datetime | None = None
    summary: str | None = Field(default=None, max_length=300)


class MoveToPoolRequest(BaseModel):
    shared: bool = True


# --- AI Smart Capture ---
class SmartParseRequest(BaseModel):
    text: str = Field(min_length=1, max_length=8000)
    business_id: int | None = None


class SmartTagItem(BaseModel):
    id: int | None = None
    name: str = Field(min_length=1, max_length=95)
    category: Literal["product", "role", "vibe"] = "product"
    color: str = Field(default="#3b82f6", pattern=r"^#[0-9a-fA-F]{6}$")


class SmartCommitRequest(BaseModel):
    target_business_id: int | None = None
    business_name: str | None = Field(default=None, max_length=250)
    phone: str | None = Field(default=None, max_length=120)
    city: str | None = Field(default=None, max_length=95)
    district: str | None = Field(default=None, max_length=95)
    source: str | None = Field(default="ثبت هوشمند", max_length=500)
    contact_name: str | None = Field(default=None, max_length=250)
    contact_role: str | None = Field(default=None, max_length=95)
    status: Literal["answered", "followup", "no_answer", "not_interested", "callback", "irrelevant"] = "answered"
    summary: str = Field(min_length=1, max_length=5000)
    next_followup_at: datetime | None = None
    tags: list[SmartTagItem] = Field(default_factory=list, max_length=30)


# --- Auth & Users ---
class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, max_length=120)
    job_title: str | None = Field(default=None, max_length=120)
    phone: str | None = Field(default=None, max_length=30)
    vcard_format: str | None = Field(default=None, max_length=200)
    contact_suffix: str | None = Field(default=None, max_length=20)
    current_password: str | None = Field(default=None, max_length=128)
    new_password: str | None = Field(default=None, min_length=8, max_length=128)


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=32)
    full_name: str | None = Field(default=None, max_length=120)
    password: str = Field(min_length=8, max_length=128)
    role: Literal["admin", "user"] = "user"


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, max_length=120)
    role: Literal["admin", "user"] | None = None
    is_active: bool | None = None
    unlock: bool | None = None


class UserPasswordReset(BaseModel):
    new_password: str = Field(min_length=8, max_length=128)


class UserOut(BaseModel):
    id: int
    username: str
    full_name: str | None
    job_title: str | None = None
    phone: str | None = None
    vcard_format: str | None = None
    contact_suffix: str | None = None
    role: str
    is_active: bool
    failed_login_attempts: int
    locked_until: datetime | None
    last_login_at: datetime | None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


class AuditLogOut(BaseModel):
    id: int
    username: str | None
    action: str
    detail: str | None
    ip_address: str | None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


# --- Message Templates ---
class MessageTemplateCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    body: str = Field(min_length=1, max_length=4000)
    category: Literal["intro", "pricing", "followup", "info", "general"] = "general"
    is_shared: bool = False


class MessageTemplateUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    body: str | None = Field(default=None, min_length=1, max_length=4000)
    category: Literal["intro", "pricing", "followup", "info", "general"] | None = None


class MessageTemplateOut(BaseModel):
    id: int
    title: str
    body: str
    category: str
    user_id: int | None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


# --- Catalog / Shared Files ---
class SharedFileOut(BaseModel):
    id: int
    title: str
    filename: str
    mime_type: str
    file_size: int
    share_token: str
    uploaded_by: int | None
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


# --- Google Integration ---
class GoogleConfigRequest(BaseModel):
    client_id: str = Field(min_length=5, max_length=255)
    client_secret: str | None = Field(default=None, max_length=500)
    redirect_uri: str = Field(min_length=5, max_length=500)


class GoogleExchangeCodeRequest(BaseModel):
    code: str = Field(min_length=4, max_length=2000)


# --- Interactive Product Showroom, Engineering Calculator & Short Tracked Links ---
class CatalogCategoryItem(BaseModel):
    id: str = Field(min_length=1, max_length=48)
    title: str = Field(min_length=1, max_length=100)
    subtitle: str = Field(default="", max_length=200)
    icon: str = Field(default="pump", max_length=32)
    sort_order: int = 0
    active: bool = True


class CatalogQuickSpec(BaseModel):
    label: str = Field(min_length=1, max_length=48)
    value: str = Field(min_length=1, max_length=64)


class CatalogModelRow(BaseModel):
    code: str = Field(min_length=1, max_length=64)
    cells: list[str] = Field(default_factory=list, max_length=12)


class CatalogProductItem(BaseModel):
    id: str = Field(min_length=1, max_length=48)
    category_id: str = Field(default="", max_length=48)
    title: str = Field(min_length=1, max_length=140)
    series_code: str = Field(default="", max_length=80)
    brand: str = Field(default="EMAX", max_length=60)
    badge: str = Field(default="", max_length=60)
    subtitle: str = Field(default="", max_length=320)
    description: str = Field(default="", max_length=2500)
    images: list[str] = Field(default_factory=list, max_length=8)
    highlights: list[str] = Field(default_factory=list, max_length=16)
    quick_specs: list[CatalogQuickSpec] = Field(default_factory=list, max_length=6)
    spec_columns: list[str] = Field(default_factory=list, max_length=12)
    models: list[CatalogModelRow] = Field(default_factory=list, max_length=60)
    calc_tags: list[str] = Field(default_factory=list, max_length=12)
    wa_text: str = Field(default="", max_length=320)
    active: bool = True
    sort_order: int = 0


class CatalogSiteSettingOut(BaseModel):
    brand_name: str
    tagline: str
    hero_note: str | None = None
    whatsapp_phone: str | None = None
    call_phone: str | None = None
    default_file_id: int | None = None
    categories: list[CatalogCategoryItem] = Field(default_factory=list)
    products: list[CatalogProductItem] = Field(default_factory=list)
    updated_at: datetime | None = None


class CatalogSiteSettingUpdate(BaseModel):
    brand_name: str = Field(min_length=1, max_length=160)
    tagline: str = Field(min_length=1, max_length=255)
    hero_note: str | None = Field(default=None, max_length=1000)
    whatsapp_phone: str | None = Field(default=None, max_length=30)
    call_phone: str | None = Field(default=None, max_length=30)
    default_file_id: int | None = None
    categories: list[CatalogCategoryItem] = Field(default_factory=list, max_length=40)
    products: list[CatalogProductItem] = Field(default_factory=list, max_length=200)


class CatalogLinkBulkCreateRequest(BaseModel):
    business_ids: list[int] = Field(min_length=1, max_length=500)
    file_id: int | None = None
    campaign_label: str | None = Field(default=None, max_length=120)


class CatalogLinkItemOut(BaseModel):
    business_id: int
    code: str
    path: str
    open_count: int = 0
    whatsapp_click_count: int = 0
    download_count: int = 0
    product_view_count: int = 0
    calc_count: int = 0
    call_click_count: int = 0
    last_opened_at: datetime | None = None


class CatalogLinkBulkCreateResponse(BaseModel):
    links: dict[str, CatalogLinkItemOut] = Field(default_factory=dict)


class CatalogLinkEventOut(BaseModel):
    id: int
    link_id: int
    business_id: int
    event_type: str
    detail: str | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class CatalogViewedProductOut(BaseModel):
    title: str
    view_count: int = 1
    last_viewed_at: datetime | None = None


class CatalogHotLeadOut(BaseModel):
    link_id: int
    code: str
    business_id: int
    business_name: str | None = None
    phone_normalized: str | None = None
    stage: str = "active"
    campaign_label: str | None = None
    open_count: int = 0
    download_count: int = 0
    product_view_count: int = 0
    calc_count: int = 0
    whatsapp_click_count: int = 0
    call_click_count: int = 0
    last_opened_at: datetime | None = None
    last_event_type: str | None = None
    last_event_detail: str | None = None
    viewed_products: list[CatalogViewedProductOut] = Field(default_factory=list)
    recent_events: list[CatalogLinkEventOut] = Field(default_factory=list)
    created_at: datetime


class CatalogRadarResponse(BaseModel):
    total_links: int = 0
    opened_links: int = 0
    total_opens: int = 0
    total_downloads: int = 0
    total_product_views: int = 0
    total_calc_uses: int = 0
    total_whatsapp_clicks: int = 0
    total_call_clicks: int = 0
    today_opens: int = 0
    hot_leads: list[CatalogHotLeadOut] = Field(default_factory=list)



BusinessDetailOut.model_rebuild()


class MobileCaptureItem(BaseModel):
    channel: Literal["sms", "whatsapp"] = "whatsapp"
    direction: Literal["incoming", "outgoing"] = "incoming"
    sender_name: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=64)
    body: str = Field(min_length=1, max_length=4000)
    timestamp_ms: int | None = None
    external_uid: str | None = Field(default=None, max_length=120)


class MobileCaptureIngestRequest(BaseModel):
    items: list[MobileCaptureItem] = Field(default_factory=list, max_length=200)


class MobileCaptureIngestResponse(BaseModel):
    ok: bool = True
    received: int = 0
    matched: int = 0
    saved: int = 0
    duplicates: int = 0
    unmatched: int = 0
