from django.contrib import admin

from .models import Customer, MeasurementField, MeasurementSet


@admin.register(Customer)
class CustomerAdmin(admin.ModelAdmin):
    list_display = ("name", "gender", "phone", "owner", "updated_at", "deleted_at")
    list_filter = ("gender", "owner")
    search_fields = ("name", "phone")


@admin.register(MeasurementField)
class MeasurementFieldAdmin(admin.ModelAdmin):
    list_display = ("name", "gender", "position", "owner", "deleted_at")
    list_filter = ("gender", "owner")
    search_fields = ("name",)


@admin.register(MeasurementSet)
class MeasurementSetAdmin(admin.ModelAdmin):
    list_display = ("customer", "taken_at", "unit", "owner", "updated_at", "deleted_at")
    list_filter = ("unit", "owner")
