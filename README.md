# 📦 Detector de Artículos Duplicados (Boxer)

Una herramienta web desarrollada en React diseñada para procesar, limpiar y unificar listas de precios de repuestos de autos, optimizada específicamente para cumplir con las reglas de negocio del sistema de gestión **Boxer**.

## 🎯 El Problema
En el sistema Boxer, la identidad de un artículo está definida por tres variables: `Proveedor + Código artículo + Código original`. Si el proveedor actualiza cualquiera de estos códigos en su lista de precios, Boxer crea un artículo nuevo tras la importación masiva. Esto genera artículos duplicados en el catálogo: el "viejo" queda con el precio desactualizado y el stock, mientras que el "nuevo" tiene los códigos correctos pero sin stock.

## ✨ La Solución
Esta aplicación automatiza la detección y fusión de estos artículos duplicados mediante un algoritmo matemático (**Union-Find** transitivo), identificando las coincidencias cruzadas y preparando los archivos exactos que Boxer necesita para corregir el inventario sin perder información de stock.

---

## 🚀 Cómo funciona (Flujo en 4 pasos)

1. **Cargar:** Se sube el archivo Excel o CSV del proveedor. El sistema permite mapear dinámicamente las columnas clave (ID Interno, Código de Artículo, Código Original, Descripción y Stock).
2. **Revisar:** El algoritmo agrupa los artículos duplicados. Automáticamente preselecciona el artículo con el **ID interno mayor** (el más reciente en la base de datos de Boxer) como el artículo a conservar. El usuario puede revisar y modificar esta selección manualmente.
3. **Verificar (Opcional):** Permite subir la lista original del proveedor para hacer una verificación cruzada, asegurando matemáticamente que en la lista corregida resultante no falten artículos originales ni se hayan inventado nuevos.
4. **Descargar:** Genera dos archivos clave:
   - 📄 `Lista_Corregida.xlsx`: El catálogo limpio, sin duplicados.
   - 📦 `Carga_Stock.xlsx`: Plantilla lista para la carga masiva en Boxer. **Solo incluye** los artículos que absorbieron a otros, transfiriendo exactamente la cantidad de stock de los artículos que van a ser eliminados.

---

## 🧠 Lógica de Negocio y Algoritmo

Para garantizar la precisión sin falsos positivos, la app obedece las siguientes reglas estrictas:

- **Normalización de códigos:** Al comparar códigos, se ignoran por completo los caracteres especiales (`.`, `-`, `/`) y se eliminan los ceros a la izquierda. **Los espacios se respetan estrictamente.**
- **Motor de detección pura:** La descripción del artículo **no se utiliza** como criterio de agrupación. Los artículos se agrupan únicamente si comparten el `Código de Artículo` o un `Código Original` válido (se ignoran celdas vacías o con el valor "0").
- **Agrupación transitiva:** Si A coincide con B por Código de Artículo, y B coincide con C por Código Original, A, B y C formarán parte del mismo grupo de duplicados.
- **Idempotencia:** Procesar una lista ya corregida no generará nuevos duplicados ni alteraciones en el stock.

---

## 🛠️ Stack Tecnológico

- **Frontend:** React 18
- **Estilos:** Tailwind CSS (diseño responsivo y componentes optimizados con `React.memo` para manejo eficiente de listas largas).
- **Procesamiento de Datos:** `SheetJS (xlsx)` para lectura y escritura de archivos en memoria del lado del cliente.
- **Arquitectura:** 100% Client-side (sin backend). Los datos nunca abandonan el navegador del usuario, garantizando privacidad y velocidad.
- **Despliegue:** Preparado para Vercel.
