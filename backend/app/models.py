from sqlalchemy import (
    Boolean,
    Column,
    Integer,
    String,
    Text,
    DateTime,
    ForeignKey,
    Table,
    Index,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship

from .database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), nullable=False, unique=True, index=True)
    full_name = Column(String(120), nullable=True)
    job_title = Column(String(120), nullable=True)
    phone = Column(String(30), nullable=True)
    vcard_format = Column(String(200), nullable=True)
    contact_suffix = Column(String(20), nullable=True)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(20), nullable=False, default="user")  # 'admin' | 'user'
    is_active = Column(Boolean, nullable=False, default=True)
    token_version = Column(Integer, nullable=False, default=1)
    failed_login_attempts = Column(Integer, nullable=False, default=0)
    locked_until = Column(DateTime(timezone=True), nullable=True)
    last_login_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class LoginRateLimit(Base):
    __tablename__ = "login_rate_limits"

    ip_address = Column(String(64), primary_key=True)
    failed_count = Column(Integer, nullable=False, default=0)
    window_started_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    blocked_until = Column(DateTime(timezone=True), nullable=True)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    username = Column(String(50), nullable=True)
    action = Column(String(64), nullable=False, index=True)
    detail = Column(String(500), nullable=True)
    ip_address = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)


class MessageTemplate(Base):
    __tablename__ = "message_templates"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(120), nullable=False)
    body = Column(Text, nullable=False)
    category = Column(String(50), nullable=False, default="general")
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class SharedFile(Base):
    __tablename__ = "shared_files"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(160), nullable=False)
    filename = Column(String(255), nullable=False)
    file_path = Column(String(255), nullable=False)
    mime_type = Column(String(120), nullable=False)
    file_size = Column(Integer, nullable=False)
    share_token = Column(String(64), nullable=False, unique=True, index=True)
    uploaded_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class GoogleIntegration(Base):
    __tablename__ = "google_integrations"

    id = Column(Integer, primary_key=True, index=True)
    account_email = Column(String(255), nullable=True)
    client_id = Column(String(255), nullable=True)
    client_secret = Column(String(500), nullable=True)
    redirect_uri = Column(String(500), nullable=True)
    access_token = Column(Text, nullable=True)
    refresh_token = Column(Text, nullable=True)
    token_expiry = Column(DateTime(timezone=True), nullable=True)
    sync_token = Column(Text, nullable=True)
    contact_group_resource = Column(String(128), nullable=True)
    last_synced_at = Column(DateTime(timezone=True), nullable=True)
    connected_by_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    is_active = Column(Boolean, nullable=False, default=False)


class GoogleContactCache(Base):
    __tablename__ = "google_contact_cache"

    id = Column(Integer, primary_key=True, index=True)
    resource_name = Column(String(128), nullable=False, unique=True, index=True)
    display_name = Column(String(255), nullable=True)
    raw_phone = Column(String(120), nullable=True)
    normalized_phone = Column(String(24), nullable=True, index=True)
    organization = Column(String(255), nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

business_tags = Table(
    "business_tags",
    Base.metadata,
    Column("business_id", Integer, ForeignKey("businesses.id", ondelete="CASCADE"), primary_key=True),
    Column("tag_id", Integer, ForeignKey("tags.id", ondelete="CASCADE"), primary_key=True),
)

business_folders = Table(
    "business_folders",
    Base.metadata,
    Column("business_id", Integer, ForeignKey("businesses.id", ondelete="CASCADE"), primary_key=True),
    Column("folder_id", Integer, ForeignKey("folders.id", ondelete="CASCADE"), primary_key=True, index=True),
)


class Business(Base):
    __tablename__ = "businesses"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=True, index=True)
    city = Column(String(100), nullable=True, index=True)
    district = Column(String(100), nullable=True, index=True)
    address = Column(Text, nullable=True)
    phone_normalized = Column(String(20), nullable=True, unique=True, index=True)
    source = Column(String(500), nullable=True)
    lead_source = Column(String(100), nullable=True, index=True)
    contact_suffix = Column(String(20), nullable=True, index=True)
    stage = Column(String(20), nullable=False, default="active", server_default="active", index=True)  # 'active' | 'pool' | 'phonebook' | 'archived'
    wa_tier = Column(String(32), nullable=True, index=True)  # 'past_buyer' | 'warm_inquiry' | 'weak_reply' | 'no_reply'
    wa_first_msg_date = Column(DateTime(timezone=True), nullable=True, index=True)
    wa_last_msg_date = Column(DateTime(timezone=True), nullable=True, index=True)
    wa_last_customer_date = Column(DateTime(timezone=True), nullable=True, index=True)
    wa_last_out_msg_date = Column(DateTime(timezone=True), nullable=True, index=True)
    wa_last_payment_date = Column(DateTime(timezone=True), nullable=True, index=True)
    wa_classification = Column(String(40), nullable=True, index=True)
    wa_classification_manual = Column(Boolean, nullable=False, default=False, server_default="false")
    wa_days_inactive = Column(Integer, nullable=True, index=True)
    wa_last_sender = Column(String(32), nullable=True)  # 'مشتری' | 'ما'
    wa_needs_reply = Column(Boolean, nullable=False, default=False, server_default="false", index=True)
    wa_priority_score = Column(Integer, nullable=False, default=0, server_default="0", index=True)
    wa_msg_count = Column(Integer, nullable=False, default=0, server_default="0")
    wa_last_preview = Column(Text, nullable=True)
    customer_grade = Column(String(20), nullable=True, index=True)  # 'strong' | 'medium' | 'weak'
    customer_role = Column(String(32), nullable=True, index=True)  # 'installer' | 'contractor' | 'reseller' | 'end_user'
    preferred_channel = Column(String(32), nullable=True, index=True)  # 'whatsapp' | 'rubika' | 'eitaa' | 'telegram' | 'bale' | 'instagram'
    avatar_path = Column(String(255), nullable=True)
    extra_data = Column(JSONB, nullable=False, default=dict)
    google_resource_name = Column(String(128), nullable=True, index=True)
    google_etag = Column(String(128), nullable=True)
    google_created_by_crm = Column(Boolean, nullable=False, default=False)
    google_sync_status = Column(String(24), nullable=False, default="none")
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    created_by_name = Column(String(120), nullable=True)
    client_request_id = Column(String(64), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    tags = relationship("Tag", secondary=business_tags, back_populates="businesses")
    folders = relationship("Folder", secondary=business_folders, back_populates="businesses")
    whatsapp_messages = relationship(
        "WhatsAppMessage",
        back_populates="business",
        cascade="all, delete-orphan",
        order_by="WhatsAppMessage.id.asc()",
    )
    contacts = relationship(
        "Contact",
        back_populates="business",
        cascade="all, delete-orphan",
        order_by="Contact.id.desc()",
    )
    interactions = relationship(
        "Interaction",
        back_populates="business",
        cascade="all, delete-orphan",
        order_by="Interaction.created_at.desc()",
    )
    attachments = relationship(
        "Attachment",
        back_populates="business",
        cascade="all, delete-orphan",
        order_by="Attachment.created_at.desc()",
    )
    social_contacts = relationship(
        "BusinessSocialContact",
        back_populates="business",
        cascade="all, delete-orphan",
        order_by="BusinessSocialContact.id.asc()",
    )


class Tag(Base):
    __tablename__ = "tags"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False, unique=True, index=True)
    category = Column(String(50), nullable=False, default="product")
    color = Column(String(20), nullable=False, default="#3b82f6")

    businesses = relationship("Business", secondary=business_tags, back_populates="tags")


class Contact(Base):
    __tablename__ = "contacts"

    id = Column(Integer, primary_key=True, index=True)
    business_id = Column(Integer, ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True)
    full_name = Column(String(255), nullable=True)
    role = Column(String(100), nullable=True)
    mobile_normalized = Column(String(20), nullable=True, index=True)
    notes = Column(Text, nullable=True)
    google_resource_name = Column(String(128), nullable=True, index=True)
    google_etag = Column(String(128), nullable=True)
    google_created_by_crm = Column(Boolean, nullable=False, default=False)
    google_sync_status = Column(String(24), nullable=False, default="none")
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    business = relationship("Business", back_populates="contacts")


class BusinessSocialContact(Base):
    __tablename__ = "business_social_contacts"

    id = Column(Integer, primary_key=True, index=True)
    business_id = Column(Integer, ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True)
    platform = Column(String(32), nullable=False, index=True)
    value = Column(String(160), nullable=False, index=True)
    note = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    business = relationship("Business", back_populates="social_contacts")


class Interaction(Base):
    __tablename__ = "interactions"

    id = Column(Integer, primary_key=True, index=True)
    business_id = Column(Integer, ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True)
    contact_id = Column(Integer, ForeignKey("contacts.id", ondelete="SET NULL"), nullable=True)
    status = Column(String(50), nullable=False, default="answered")
    summary = Column(Text, nullable=False)
    next_followup_at = Column(DateTime(timezone=True), nullable=True, index=True)
    client_request_id = Column(String(64), nullable=True, index=True)
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    created_by_name = Column(String(120), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    business = relationship("Business", back_populates="interactions")


class Attachment(Base):
    __tablename__ = "attachments"

    id = Column(Integer, primary_key=True, index=True)
    business_id = Column(Integer, ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True)
    file_path = Column(String(255), nullable=False)
    caption = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    business = relationship("Business", back_populates="attachments")


class Folder(Base):
    __tablename__ = "folders"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False, unique=True, index=True)
    color = Column(String(32), nullable=False, default="blue")
    is_system = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    businesses = relationship("Business", secondary=business_folders, back_populates="folders")


class WhatsAppMessage(Base):
    __tablename__ = "whatsapp_messages"
    __table_args__ = (
        Index("ix_whatsapp_messages_business_id_id", "business_id", "id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    business_id = Column(Integer, ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True)
    ts = Column(String(64), nullable=True, index=True)
    from_me = Column(Boolean, nullable=False, default=False)
    msg_type = Column(String(32), nullable=False, default="text")
    text = Column(Text, nullable=True)
    wa_msg_uid = Column(String(128), nullable=True, index=True)

    business = relationship("Business", back_populates="whatsapp_messages")


class AppRelease(Base):
    __tablename__ = "app_releases"

    id = Column(Integer, primary_key=True, index=True)
    platform = Column(String(32), nullable=False, unique=True, index=True, default="android")
    latest_version = Column(String(32), nullable=False, default="2.1.0")
    version_code = Column(Integer, nullable=False, default=3)
    min_supported_version = Column(String(32), nullable=True)
    release_notes = Column(Text, nullable=True)
    download_url = Column(String(500), nullable=True)
    apk_file_path = Column(String(255), nullable=True)
    apk_filename = Column(String(255), nullable=True)
    apk_file_size = Column(Integer, nullable=True)
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)


class CatalogSiteSetting(Base):
    __tablename__ = "catalog_site_settings"

    id = Column(Integer, primary_key=True, index=True)
    brand_name = Column(String(160), nullable=False, default="بازرگانی نمونه")
    tagline = Column(
        String(255),
        nullable=False,
        default="واردکننده مستقیم تجهیزات استخری ایماکس، سونا، جکوزی و موتور برق",
    )
    hero_note = Column(
        Text,
        nullable=True,
        default="تأمین مستقیم همکار و فروشگاه‌ها • مشاوره فنی تخصصی • ارسال سریع به سراسر ایران",
    )
    whatsapp_phone = Column(String(30), nullable=True)
    call_phone = Column(String(30), nullable=True)
    default_file_id = Column(Integer, ForeignKey("shared_files.id", ondelete="SET NULL"), nullable=True)
    categories_json = Column(JSONB, nullable=False, default=list)
    products_json = Column(JSONB, nullable=False, default=list)
    seed_revision = Column(Integer, nullable=False, default=0, server_default="0")
    updated_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)


class CatalogLink(Base):
    __tablename__ = "catalog_links"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(16), nullable=False, unique=True, index=True)
    business_id = Column(Integer, ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True)
    file_id = Column(Integer, ForeignKey("shared_files.id", ondelete="SET NULL"), nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    campaign_label = Column(String(120), nullable=True)
    open_count = Column(Integer, nullable=False, default=0, server_default="0")
    download_count = Column(Integer, nullable=False, default=0, server_default="0")
    product_view_count = Column(Integer, nullable=False, default=0, server_default="0")
    calc_count = Column(Integer, nullable=False, default=0, server_default="0")
    whatsapp_click_count = Column(Integer, nullable=False, default=0, server_default="0")
    call_click_count = Column(Integer, nullable=False, default=0, server_default="0")
    last_opened_at = Column(DateTime(timezone=True), nullable=True, index=True)
    last_event_type = Column(String(32), nullable=True)
    last_event_detail = Column(String(160), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    business = relationship("Business")
    events = relationship(
        "CatalogLinkEvent",
        back_populates="link",
        cascade="all, delete-orphan",
        order_by="CatalogLinkEvent.created_at.desc()",
    )


class CatalogLinkEvent(Base):
    __tablename__ = "catalog_link_events"

    id = Column(Integer, primary_key=True, index=True)
    link_id = Column(Integer, ForeignKey("catalog_links.id", ondelete="CASCADE"), nullable=False, index=True)
    business_id = Column(Integer, ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True)
    event_type = Column(String(32), nullable=False, index=True)  # 'open' | 'download' | 'whatsapp' | 'call'
    detail = Column(String(160), nullable=True)
    ip_address = Column(String(64), nullable=True)
    user_agent = Column(String(240), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)

    link = relationship("CatalogLink", back_populates="events")


class TeamChatMessage(Base):
    __tablename__ = "team_chat_messages"
    __table_args__ = (
        Index("ix_team_chat_messages_room_id", "room_key", "id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    room_key = Column(String(64), nullable=False, index=True)  # 'general' | 'dm:{low}:{high}'
    sender_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    sender_name = Column(String(120), nullable=False)
    recipient_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    body = Column(Text, nullable=True)
    reply_to_id = Column(Integer, ForeignKey("team_chat_messages.id", ondelete="SET NULL"), nullable=True, index=True)
    attachment_path = Column(String(255), nullable=True)
    attachment_name = Column(String(255), nullable=True)
    attachment_mime = Column(String(120), nullable=True)
    attachment_size = Column(Integer, nullable=True)
    attachment_kind = Column(String(24), nullable=True)  # 'image'|'pdf'|'excel'|'doc'|'archive'|'audio'|'video'|'file'
    is_edited = Column(Boolean, nullable=False, default=False, server_default="false")
    edited_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)


class TeamChatReadReceipt(Base):
    __tablename__ = "team_chat_read_receipts"
    __table_args__ = (
        UniqueConstraint("room_key", "user_id", name="uq_team_chat_read_room_user"),
    )

    id = Column(Integer, primary_key=True, index=True)
    room_key = Column(String(64), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    last_read_message_id = Column(Integer, nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)



