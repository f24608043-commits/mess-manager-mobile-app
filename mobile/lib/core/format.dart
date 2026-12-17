import 'package:intl/intl.dart';

/// Small formatting helpers used across the app.
class Fmt {
  Fmt._();

  static final _money = NumberFormat('#,##0.##');
  static final _qty = NumberFormat('#,##0.###');
  static final _date = DateFormat('dd MMM yyyy');
  static final _dateTime = DateFormat('dd MMM yyyy, hh:mm a');
  static final _month = DateFormat('MMMM yyyy');

  static String money(num? v) => 'Rs. ${_money.format(v ?? 0)}';
  static String qty(num? v) => _qty.format(v ?? 0);

  static String date(String? iso) {
    if (iso == null || iso.isEmpty) return '—';
    final dt = DateTime.tryParse(iso);
    return dt == null ? iso : _date.format(dt);
  }

  static String dateTime(String? iso) {
    if (iso == null || iso.isEmpty) return '—';
    final dt = DateTime.tryParse(iso);
    return dt == null ? iso : _dateTime.format(dt);
  }

  static String today() => _date.format(DateTime.now());
  static String monthName() => _month.format(DateTime.now());

  /// Accepts YYYY-MM-DD or ISO timestamp, returns YYYY-MM-DD.
  static String day(String? iso) {
    if (iso == null || iso.isEmpty) return '';
    return iso.length >= 10 ? iso.substring(0, 10) : iso;
  }
}
