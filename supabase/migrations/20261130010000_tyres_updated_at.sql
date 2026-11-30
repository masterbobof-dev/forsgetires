-- Коли товар справді змінився (назва, ціна, наявність, фото, опис…) — для карти сайту: Google бачить свіжі зміни
-- і швидше оновлює ціну й наявність у пошуку. Порожні «перезаписи» з програми тих самих значень дату не чіпають.
alter table public.tyres add column if not exists updated_at timestamptz;
update public.tyres set updated_at = created_at where updated_at is null;
alter table public.tyres alter column updated_at set default now();

create or replace function public.tyres_touch_updated_at()
returns trigger language plpgsql as $$
begin
  if (new.title, new.price, new.old_price, new.in_stock, new.on_order, new.image_url, new.gallery, new.description,
      new.seo_title, new.seo_description, new.category_id, new.manufacturer, new.catalog_number, new.slug, new.hidden_on_site, new.attributes)
     is distinct from
     (old.title, old.price, old.old_price, old.in_stock, old.on_order, old.image_url, old.gallery, old.description,
      old.seo_title, old.seo_description, old.category_id, old.manufacturer, old.catalog_number, old.slug, old.hidden_on_site, old.attributes)
  then new.updated_at := now(); end if;
  return new;
end $$;
drop trigger if exists tyres_touch_updated_at on public.tyres;
create trigger tyres_touch_updated_at before update on public.tyres for each row execute function public.tyres_touch_updated_at();
