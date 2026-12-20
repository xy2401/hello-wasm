(module
  ;; Two float32 vectors share a single page. Accumulate in float64.
  (memory (export "memory") 1 1)
  (func $sum (param $a i32) (param $b i32) (param $n i32) (param $mode i32) (result f64)
    (local $x f64) (local $y f64) (local $term f64) (local $total f64)
    (block $done
      (loop $next
        (br_if $done (i32.eqz (local.get $n)))
        (local.set $x (f64.promote_f32 (f32.load (local.get $a))))
        (local.set $y (f64.promote_f32 (f32.load (local.get $b))))
        (if (i32.eqz (local.get $mode))
          (then (local.set $term (f64.mul (local.get $x) (local.get $y))))
          (else
            (local.set $term (f64.abs (f64.sub (local.get $x) (local.get $y))))
            (if (i32.eq (local.get $mode) (i32.const 2))
              (then (local.set $term (f64.mul (local.get $term) (local.get $term)))))))
        (local.set $total (f64.add (local.get $total) (local.get $term)))
        (local.set $a (i32.add (local.get $a) (i32.const 4)))
        (local.set $b (i32.add (local.get $b) (i32.const 4)))
        (local.set $n (i32.sub (local.get $n) (i32.const 1)))
        (br $next)))
    (local.get $total))
  (func (export "dot") (param i32 i32 i32) (result f64)
    (call $sum (local.get 0) (local.get 1) (local.get 2) (i32.const 0)))
  (func (export "l1") (param i32 i32 i32) (result f64)
    (call $sum (local.get 0) (local.get 1) (local.get 2) (i32.const 1)))
  (func (export "l2") (param i32 i32 i32) (result f64)
    (f64.sqrt (call $sum (local.get 0) (local.get 1) (local.get 2) (i32.const 2)))))
