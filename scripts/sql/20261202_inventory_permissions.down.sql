BEGIN;
DELETE FROM public.role_permissions rp USING public.roles r, public.permissions p
 WHERE rp.role_id = r.id AND rp.permission_id = p.id AND upper(r.name) = 'STAFF'
   AND p.code IN ('inventory.read', 'inventory.create', 'inventory.stocktake');
DELETE FROM public.role_permissions rp USING public.permissions p
 WHERE rp.permission_id = p.id AND p.code IN ('inventory.reverse', 'inventory.stocktake', 'inventory.stocktake.approve', 'inventory.recall');
DELETE FROM public.permissions WHERE code IN ('inventory.reverse', 'inventory.stocktake', 'inventory.stocktake.approve', 'inventory.recall');
COMMIT;
