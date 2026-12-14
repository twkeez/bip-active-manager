-- Contacts per month on each tier in Services & Tiers, plus Reputation and Blog
-- (Tom, Dec 14 2026: "Foundation gets 1 communication a month. Only Blog gets 1
-- a month." and "Add them"). Premium and Premium Plus get 2.
--
-- The page's saved content lives in service_content ('tiers') as JSON. This:
--   1. keeps a copy of the current content under 'tiers_backup_20261214';
--   2. adds contactsPerMonth to each SEO, PPC and Social tier that has none
--      (Foundation 1, everything else 2);
--   3. adds a Reputation table (Foundation 1, Premium 2) and a Blog table
--      (one column, 1) when they aren't there. Neither has scope rows yet.
-- Nothing is deleted, and wording already on the page is untouched.
-- Safe to run more than once.

insert into public.service_content (content_key, data)
select 'tiers_backup_20261214', data from public.service_content where content_key = 'tiers'
on conflict (content_key) do nothing;

update public.service_content sc
set data = (
    select coalesce(jsonb_agg(
      case
        when t->>'key' in ('seo', 'ppc', 'social') then jsonb_set(
          t,
          '{tiers}',
          (
            select jsonb_agg(
              case
                when c ? 'contactsPerMonth' then c
                else c || jsonb_build_object('contactsPerMonth', case when c->>'key' = 'foundation' then 1 else 2 end)
              end
              order by i
            )
            from jsonb_array_elements(t->'tiers') with ordinality as x(c, i)
          )
        )
        else t
      end
      order by o
    ), '[]'::jsonb)
    from jsonb_array_elements(sc.data) with ordinality as y(t, o)
  )
  || case when exists (select 1 from jsonb_array_elements(sc.data) e where e->>'key' = 'orm') then '[]'::jsonb
     else jsonb_build_array(jsonb_build_object(
       'key', 'orm',
       'label', 'Reputation (ORM)',
       'summary', 'Online reputation management. The scope for each tier hasn''t been written here yet; add it with Edit.',
       'tiers', jsonb_build_array(
         jsonb_build_object('key', 'foundation', 'label', 'Foundation', 'contactsPerMonth', 1),
         jsonb_build_object('key', 'premium', 'label', 'Premium', 'contactsPerMonth', 2)
       ),
       'rows', '[]'::jsonb
     )) end
  || case when exists (select 1 from jsonb_array_elements(sc.data) e where e->>'key' = 'blog') then '[]'::jsonb
     else jsonb_build_array(jsonb_build_object(
       'key', 'blog',
       'label', 'Blog',
       'summary', 'Monthly blog posts. Clients are set by the number of posts a month rather than by tier, so Blog has one column.',
       'tiers', jsonb_build_array(
         jsonb_build_object('key', 'blog', 'label', 'Blog', 'contactsPerMonth', 1)
       ),
       'rows', '[]'::jsonb
     )) end,
  updated_at = now()
where sc.content_key = 'tiers'
  and jsonb_typeof(sc.data) = 'array';
