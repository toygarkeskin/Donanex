-- Kuyruğa verilmiş eski olaylardan kişisel alanları ve tek kullanımlık kodları siler.
-- Gönderilmeyi bekleyen olaylara dokunmaz. Yeni olaylarda bunu markPublished yapar
-- (liste: DomainEvent.ts, SENSITIVE_PAYLOAD_KEYS).
UPDATE outbox_messages
SET payload = payload - ARRAY[
  'email', 'fullName', 'ip', 'device', 'passkeyName',
  'code', 'resetToken', 'verificationToken', 'trackingCode',
  'subject', 'body', 'question', 'answer', 'answeredBy', 'storeNote'
]
WHERE published_at IS NOT NULL
  AND payload ?| ARRAY[
    'email', 'fullName', 'ip', 'device', 'passkeyName',
    'code', 'resetToken', 'verificationToken', 'trackingCode',
    'subject', 'body', 'question', 'answer', 'answeredBy', 'storeNote'
  ];
