-- Permiso nuevo: lo reciben los Administradores de las empresas que ya existen. El
-- Dueño tiene todos siempre, y las empresas nuevas lo traen del catálogo del código.
INSERT INTO `permisos` (`id`, `codigo`, `modulo`, `descripcion`)
VALUES (UUID(), 'productos.desactivar', 'Stock', 'Desactivar y reactivar productos');

INSERT INTO `roles_permisos` (`rol_id`, `permiso_id`, `negocio_id`)
SELECT r.`id`, p.`id`, r.`negocio_id`
FROM `roles` r JOIN `permisos` p ON p.`codigo` = 'productos.desactivar'
WHERE r.`clave` = 'ADMINISTRADOR';
