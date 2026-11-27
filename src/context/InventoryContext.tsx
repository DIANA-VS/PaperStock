import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase } from '../constants/supabaseConfig';
import {
  Category,
  Product,
  Movement,
  AppNotification,
  getStockStatus,
} from '../types';

// ---- Helpers para convertir entre snake_case (SQL) y camelCase (TypeScript) ----

function rowToCategory(row: any): Category {
  return { id: row.id, name: row.name, icon: row.icon, color: row.color };
}

function rowToProduct(row: any): Product {
  return {
    id: row.id,
    name: row.name,
    categoryId: row.category_id,
    description: row.description ?? undefined,
    price: Number(row.price),
    quantity: row.quantity,
    minStock: row.min_stock,
    supplier: row.supplier ?? undefined,
  };
}

function rowToMovement(row: any): Movement {
  return {
    id: row.id,
    type: row.type,
    productId: row.product_id,
    quantity: row.quantity,
    date: row.date,
    note: row.note ?? undefined,
    supplier: row.supplier ?? undefined,
    client: row.client ?? undefined,
    reason: row.reason ?? undefined,
  };
}

function rowToNotification(row: any): AppNotification {
  return {
    id: row.id,
    title: row.title,
    message: row.message,
    date: row.date,
    type: row.type,
    read: row.read,
  };
}

type Result = { ok: boolean; error?: string };

interface InventoryContextType {
  categories: Category[];
  products: Product[];
  movements: Movement[];
  notifications: AppNotification[];
  isLoading: boolean;
  addProduct: (p: Omit<Product, 'id'>) => Promise<Result>;
  updateProduct: (id: string, p: Omit<Product, 'id'>) => Promise<Result>;
  deleteProduct: (id: string) => Promise<Result>;
  addCategory: (name: string, icon: string, color: string) => Promise<Result>;
  registerEntrada: (productId: string, quantity: number, supplier: string, note?: string) => Promise<{ ok: boolean; error?: string }>;
  registerSalida: (productId: string, quantity: number, client: string, reason: 'venta' | 'uso_interno', note?: string) => Promise<{ ok: boolean; error?: string }>;
  markNotificationRead: (id: string) => Promise<void>;
  getProduct: (id: string) => Product | undefined;
  getCategory: (id: string) => Category | undefined;
}

const InventoryContext = createContext<InventoryContextType | undefined>(undefined);

export function InventoryProvider({ children }: { children: React.ReactNode }) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const reloadAll = useCallback(async () => {
    const [catRes, prodRes, movRes, notifRes] = await Promise.all([
      supabase.from('categories').select('*').order('name'),
      supabase.from('products').select('*').order('name'),
      supabase.from('movements').select('*').order('date', { ascending: false }),
      supabase.from('notifications').select('*').order('date', { ascending: false }),
    ]);
    if (catRes.data) setCategories(catRes.data.map(rowToCategory));
    if (prodRes.data) setProducts(prodRes.data.map(rowToProduct));
    if (movRes.data) setMovements(movRes.data.map(rowToMovement));
    if (notifRes.data) setNotifications(notifRes.data.map(rowToNotification));
    setIsLoading(false);
  }, []);

  // Carga inicial + suscripción en tiempo real a cambios en las 4 tablas
  useEffect(() => {
    reloadAll();

    const channel = supabase
      .channel('paperstock-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, reloadAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, reloadAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'movements' }, reloadAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, reloadAll)
      .subscribe();

    // Importante: cuando la sesión termina de confirmarse (o cambia), volvemos
    // a cargar los datos. Sin esto, si la app consulta antes de que el login
    // termine de confirmarse, la seguridad (RLS) bloquea la respuesta y los
    // selects de categoría/producto quedan vacíos para siempre.
    const { data: authListener } = supabase.auth.onAuthStateChange(() => {
      reloadAll();
    });

    return () => {
      supabase.removeChannel(channel);
      authListener.subscription.unsubscribe();
    };
  }, [reloadAll]);

  const friendly = (error: any): string => {
    const m: string = error?.message ?? '';
    if (m.includes('row-level security') || m.includes('permission')) {
      return 'No tienes permiso para realizar esta acción (solo administradores).';
    }
    if (m.includes('Network') || m.includes('fetch')) return 'No hay conexión a internet.';
    return m || 'Ocurrió un error. Intenta de nuevo.';
  };

  const addProduct = useCallback(async (p: Omit<Product, 'id'>): Promise<Result> => {
    const { error } = await supabase.from('products').insert({
      name: p.name,
      category_id: p.categoryId,
      description: p.description ?? null,
      price: p.price,
      quantity: p.quantity,
      min_stock: p.minStock,
      supplier: p.supplier ?? null,
    });
    if (error) return { ok: false, error: friendly(error) };
    await reloadAll();
    return { ok: true };
  }, [reloadAll]);

  const updateProduct = useCallback(async (id: string, p: Omit<Product, 'id'>): Promise<Result> => {
    const { data, error } = await supabase
      .from('products')
      .update({
        name: p.name,
        category_id: p.categoryId,
        description: p.description ?? null,
        price: p.price,
        quantity: p.quantity,
        min_stock: p.minStock,
        supplier: p.supplier ?? null,
      })
      .eq('id', id)
      .select('id');
    if (error) return { ok: false, error: friendly(error) };
    // Si la seguridad (RLS) bloquea la edición, Supabase no da error pero tampoco modifica filas
    if (!data || data.length === 0) {
      return { ok: false, error: 'No tienes permiso para editar este producto (solo administradores).' };
    }
    await reloadAll();
    return { ok: true };
  }, [reloadAll]);

  const deleteProduct = useCallback(async (id: string): Promise<Result> => {
    const { data, error } = await supabase.from('products').delete().eq('id', id).select('id');
    if (error) return { ok: false, error: friendly(error) };
    if (!data || data.length === 0) {
      return { ok: false, error: 'No tienes permiso para eliminar este producto (solo administradores).' };
    }
    await reloadAll();
    return { ok: true };
  }, [reloadAll]);

  const addCategory = useCallback(async (name: string, icon: string, color: string): Promise<Result> => {
    const { error } = await supabase.from('categories').insert({ name, icon, color });
    if (error) return { ok: false, error: friendly(error) };
    await reloadAll();
    return { ok: true };
  }, [reloadAll]);

  // Entradas y salidas se registran con la función register_movement de PostgreSQL:
  // actualiza el stock, guarda el movimiento y crea las notificaciones en una sola
  // transacción, y funciona tanto para administradores como para empleados.
  const registerEntrada = useCallback(
    async (productId: string, quantity: number, supplier: string, note?: string): Promise<Result> => {
      if (quantity <= 0) return { ok: false, error: 'La cantidad debe ser mayor a 0.' };
      if (!products.find((p) => p.id === productId)) return { ok: false, error: 'Selecciona un producto.' };
      const { error } = await supabase.rpc('register_movement', {
        p_type: 'entrada',
        p_product_id: productId,
        p_quantity: quantity,
        p_supplier: supplier,
        p_client: null,
        p_reason: null,
        p_note: note ?? null,
      });
      if (error) return { ok: false, error: friendly(error) };
      await reloadAll();
      return { ok: true };
    },
    [products, reloadAll]
  );

  const registerSalida = useCallback(
    async (productId: string, quantity: number, client: string, reason: 'venta' | 'uso_interno', note?: string): Promise<Result> => {
      if (quantity <= 0) return { ok: false, error: 'La cantidad debe ser mayor a 0.' };
      const product = products.find((p) => p.id === productId);
      if (!product) return { ok: false, error: 'Selecciona un producto.' };
      if (quantity > product.quantity) {
        return { ok: false, error: `Solo hay ${product.quantity} pzas. disponibles en stock.` };
      }
      const { error } = await supabase.rpc('register_movement', {
        p_type: 'salida',
        p_product_id: productId,
        p_quantity: quantity,
        p_supplier: null,
        p_client: client,
        p_reason: reason,
        p_note: note ?? null,
      });
      if (error) return { ok: false, error: friendly(error) };
      await reloadAll();
      return { ok: true };
    },
    [products, reloadAll]
  );

  const markNotificationRead = useCallback(async (id: string) => {
    await supabase.from('notifications').update({ read: true }).eq('id', id);
    await reloadAll();
  }, [reloadAll]);

  const getProduct = useCallback((id: string) => products.find((p) => p.id === id), [products]);
  const getCategory = useCallback((id: string) => categories.find((c) => c.id === id), [categories]);

  return (
    <InventoryContext.Provider
      value={{
        categories,
        products,
        movements,
        notifications,
        isLoading,
        addProduct,
        updateProduct,
        deleteProduct,
        addCategory,
        registerEntrada,
        registerSalida,
        markNotificationRead,
        getProduct,
        getCategory,
      }}
    >
      {children}
    </InventoryContext.Provider>
  );
}

export function useInventory() {
  const ctx = useContext(InventoryContext);
  if (!ctx) throw new Error('useInventory debe usarse dentro de InventoryProvider');
  return ctx;
}

export { getStockStatus };
